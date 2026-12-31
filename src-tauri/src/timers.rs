//! What the sheep shall tell the user and when. Kept as a small JSON file, so that it outlasts a restart.
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::PathBuf,
    sync::{Mutex, Once},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager};
use windows::Win32::{
    Foundation::SYSTEMTIME,
    System::SystemInformation::{GetLocalTime, GetSystemTime},
};

/// What decides when a timer is due.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// So many minutes after it is switched on.
    Minutes,
    /// When the clock shows a time.
    Clock,
}

/// Timers stay in the list until the user deletes them, and are switched on and off.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Timer {
    /// 0 is one that is not in the list yet.
    pub id: u64,
    pub on: bool,
    pub kind: Kind,
    pub minutes: u64,
    /// "15:30"
    pub clock: String,
    /// Every so many minutes, or every day. If not, it switches itself off when it is due.
    pub repeat: bool,
    pub sound: bool,
    /// The user's own words. Empty means the usual ones.
    pub text: String,
    /// When it is due next, in milliseconds since 1970 as in JavaScript. 0 while it is off.
    pub at: u64,
}

impl Default for Timer {
    fn default() -> Self {
        Self { id: 0, on: false, kind: Kind::Minutes, minutes: 5, clock: "12:00".into(), repeat: false, sound: true, text: String::new(), at: 0 }
    }
}

// Both are known to ui/timer.js too.
const MOST: usize = 20;
const LONGEST: usize = 30;

const MINUTE: u64 = 60_000;
const DAY: u64 = 1440 * MINUTE;

#[derive(Clone, Copy)]
struct Now {
    /// Milliseconds since 1970.
    at: u64,
    /// How far the user's clock is ahead of the universal one, within a day.
    ahead: u64,
}

impl Now {
    fn read() -> Self {
        let of_day = |t: SYSTEMTIME| ((t.wHour as u64 * 60 + t.wMinute as u64) * 60 + t.wSecond as u64) * 1000 + t.wMilliseconds as u64;
        let (local, universal) = unsafe { (GetLocalTime(), GetSystemTime()) };
        // Whole minutes, as a moment has passed between the two.
        let ahead = (of_day(local) + DAY - of_day(universal) + MINUTE / 2) % DAY / MINUTE * MINUTE;
        Self { at: SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64), ahead }
    }
}

/// "15:30" in milliseconds since midnight.
fn parse_clock(clock: &str) -> Option<u64> {
    let (hours, minutes) = clock.split_once(':')?;
    let (hours, minutes) = (hours.parse::<u64>().ok()?, minutes.parse::<u64>().ok()?);
    (hours < 24 && minutes < 60).then_some((hours * 60 + minutes) * MINUTE)
}

impl Timer {
    /// Puts right what can be, and turns down what cannot.
    fn checked(mut self) -> Result<Self, String> {
        parse_clock(&self.clock).ok_or("not a time")?;
        self.minutes = self.minutes.clamp(1, 1440);
        self.text = self.text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(LONGEST).collect();
        Ok(self)
    }

    /// When it is due if it starts now. A time that has passed today is meant for tomorrow.
    fn start(&self, now: Now) -> u64 {
        match self.kind {
            Kind::Minutes => now.at + self.minutes * MINUTE,
            Kind::Clock => {
                let left = (parse_clock(&self.clock).unwrap_or(0) + DAY - (now.at + now.ahead) % DAY) % DAY;
                now.at + if left == 0 { DAY } else { left }
            }
        }
    }

    /// What becomes of it once it was due.
    fn go_on(&mut self, now: Now) {
        self.on = self.repeat;
        self.at = match self.kind {
            _ if !self.repeat => 0,
            // Keeps its rhythm, but after a long sleep it does not make up for what was missed.
            Kind::Minutes if !self.late(now) => self.at + self.minutes * MINUTE,
            _ => self.start(now),
        };
    }

    fn late(&self, now: Now) -> bool {
        now.at >= self.at + MINUTE
    }
}

/// Adds a timer or changes the one with its id. Being switched on starts it, as does another time for it.
fn put(list: &mut Vec<Timer>, timer: Timer, now: Now) -> Result<(), String> {
    let mut timer = timer.checked()?;
    let known = list.iter().position(|t| t.id == timer.id);
    let same = known.map(|i| &list[i]).filter(|t| t.on && (t.kind, t.minutes, &t.clock) == (timer.kind, timer.minutes, &timer.clock));
    timer.at = match same {
        _ if !timer.on => 0,
        Some(running) => running.at,
        None => timer.start(now),
    };
    match known {
        Some(i) => list[i] = timer,
        None if timer.id != 0 => return Err("no such timer".into()),
        None if list.len() >= MOST => return Err("too many timers".into()),
        None => {
            timer.id = list.iter().map(|t| t.id).max().unwrap_or(0) + 1;
            list.push(timer);
        }
    }
    Ok(())
}

/// Those whose time has come, the earliest first. In the list they go on to their next time or switch themselves off.
fn take_due(list: &mut [Timer], now: Now) -> Vec<Timer> {
    let mut due = Vec::new();
    for timer in list.iter_mut().filter(|t| t.on && t.at <= now.at) {
        // "Every 30 minutes" is of no use hours later, unlike a time of the day.
        if !(timer.repeat && timer.kind == Kind::Minutes && timer.late(now)) {
            due.push(timer.clone());
        }
        timer.go_on(now);
    }
    due.sort_by_key(|t| t.at);
    due
}

pub struct Timers(Mutex<Vec<Timer>>);

fn file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join("timers.json"))
}

impl Timers {
    /// A missing or damaged file means none.
    pub fn load(app: &AppHandle) -> Self {
        let kept = file(app)
            .and_then(|path| fs::read_to_string(path).ok())
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        Self(Mutex::new(kept))
    }

    pub fn get(&self) -> Vec<Timer> {
        self.0.lock().unwrap().clone()
    }

    pub fn put(&self, app: &AppHandle, timer: Timer) -> Result<(), String> {
        self.change(app, |list| put(list, timer, Now::read()))
    }

    pub fn remove(&self, app: &AppHandle, id: u64) -> Result<(), String> {
        self.change(app, |list| {
            list.retain(|t| t.id != id);
            Ok(())
        })
    }

    /// What could not be kept is not changed at all.
    fn change(&self, app: &AppHandle, how: impl FnOnce(&mut Vec<Timer>) -> Result<(), String>) -> Result<(), String> {
        let mut list = self.0.lock().unwrap();
        let mut next = list.clone();
        how(&mut next)?;
        save(app, &next)?;
        *list = next;
        tell_pages(app, &list)
    }

    fn due(&self, app: &AppHandle) -> Vec<Timer> {
        let now = Now::read();
        let mut list = self.0.lock().unwrap();
        let before = list.clone();
        let due = take_due(&mut list, now);
        if *list != before {
            if let Err(error) = save(app, &list).and_then(|_| tell_pages(app, &list)) {
                eprintln!("cannot keep the timers: {error}");
            }
        }
        due
    }
}

fn save(app: &AppHandle, list: &[Timer]) -> Result<(), String> {
    let path = file(app).ok_or("no settings folder")?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(path, serde_json::to_string_pretty(list).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

fn tell_pages(app: &AppHandle, list: &[Timer]) -> Result<(), String> {
    app.emit("timers", list).map_err(|e| e.to_string())
}

/// Hands over each timer when its time has come. It goes by the clock on the wall, so those that
/// came due while the computer slept or the app was closed are handed over right afterwards.
pub fn watch(app: AppHandle, ring: fn(&AppHandle, Timer)) {
    static STARTED: Once = Once::new();
    STARTED.call_once(|| {
        thread::spawn(move || loop {
            for timer in app.state::<Timers>().due(&app) {
                ring(&app, timer);
            }
            thread::sleep(Duration::from_millis(250));
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const AHEAD: u64 = 9 * 60 * MINUTE;
    /// A day on which the user's clock shows this.
    fn when(hours: u64, minutes: u64) -> Now {
        Now { at: 20_000 * DAY + (hours * 60 + minutes) * MINUTE + DAY - AHEAD, ahead: AHEAD }
    }
    fn after(now: Now, minutes: u64) -> Now {
        Now { at: now.at + minutes * MINUTE, ..now }
    }
    fn minutes(minutes: u64, repeat: bool) -> Timer {
        Timer { on: true, minutes, repeat, ..Default::default() }
    }
    fn clock(clock: &str, repeat: bool) -> Timer {
        Timer { on: true, kind: Kind::Clock, clock: clock.into(), repeat, ..Default::default() }
    }
    fn list(timers: &[Timer], now: Now) -> Vec<Timer> {
        let mut list = Vec::new();
        for timer in timers {
            put(&mut list, timer.clone(), now).unwrap();
        }
        list
    }

    #[test]
    fn once_switches_itself_off_and_stays() {
        let now = when(15, 0);
        let mut list = list(&[minutes(5, false), clock("15:03", false)], now);
        assert!(take_due(&mut list, after(now, 2)).is_empty());
        let due: Vec<_> = take_due(&mut list, after(now, 5)).iter().map(|t| t.id).collect();
        assert_eq!(due, [2, 1]);
        assert!(list.len() == 2 && list.iter().all(|t| !t.on && t.at == 0));
        assert!(take_due(&mut list, after(now, 5000)).is_empty());
        // Switched on again it starts anew.
        let again = Timer { on: true, ..list[0].clone() };
        put(&mut list, again, after(now, 60)).unwrap();
        assert_eq!(list[0].at, after(now, 65).at);
    }

    #[test]
    fn clock_is_for_today_or_tomorrow() {
        let now = when(15, 30);
        for (time, left) in [("15:31", 1), ("15:30", 1440), ("15:29", 1439), ("00:00", 510), ("08:59", 1049)] {
            assert_eq!(clock(time, false).start(now), after(now, left).at, "{time}");
        }
    }

    #[test]
    fn repeats() {
        let now = when(9, 0);
        let mut list = list(&[minutes(30, true), clock("09:10", true)], now);
        // A little late, as always, which does not add up.
        let first = Now { at: after(now, 30).at + 200, ..now };
        assert_eq!(take_due(&mut list, first).len(), 2);
        assert_eq!(list[0].at, after(now, 60).at);
        assert_eq!(list[1].at, after(now, 1450).at);
        assert!(take_due(&mut list, first).is_empty());
        // After a night only the time of the day is still told, and once.
        let later = after(now, 3 * 1440);
        let due: Vec<_> = take_due(&mut list, later).iter().map(|t| t.id).collect();
        assert_eq!(due, [2]);
        assert_eq!(list[0].at, after(later, 30).at);
        assert_eq!(list[1].at, after(later, 10).at);
    }

    #[test]
    fn only_another_time_starts_it_anew() {
        let now = when(9, 0);
        let mut list = list(&[minutes(30, false)], now);
        let quiet = Timer { sound: false, text: "x".into(), repeat: true, ..list[0].clone() };
        put(&mut list, quiet, after(now, 10)).unwrap();
        assert!(!list[0].sound && list[0].at == after(now, 30).at);
        let longer = Timer { minutes: 40, ..list[0].clone() };
        put(&mut list, longer, after(now, 10)).unwrap();
        assert_eq!(list[0].at, after(now, 50).at);
        let off = Timer { on: false, ..list[0].clone() };
        put(&mut list, off, now).unwrap();
        assert_eq!((list.len(), list[0].at), (1, 0));
    }

    #[test]
    fn turns_down_what_makes_no_sense() {
        let now = when(9, 0);
        let mut list = list(&[Timer { text: format!(" お茶\n {}", "あ".repeat(50)), ..minutes(0, true) }], now);
        assert_eq!((list[0].text.chars().count(), list[0].minutes), (LONGEST, 1));
        assert!(list[0].text.starts_with("お茶 あ"));
        for time in ["", "24:00", "9:60", "x:1"] {
            assert!(put(&mut list, clock(time, false), now).is_err());
        }
        assert!(put(&mut list, Timer { id: 9, ..minutes(5, false) }, now).is_err());
        while list.len() < MOST {
            put(&mut list, minutes(5, false), now).unwrap();
        }
        assert!(put(&mut list, minutes(5, false), now).is_err());
    }

    #[test]
    fn sounds_unless_told_otherwise() {
        let timer = serde_json::from_str::<Timer>(r#"{"kind": "clock", "clock": "15:30"}"#).unwrap();
        assert!(timer.sound && !timer.repeat && timer.kind == Kind::Clock);
    }
}
