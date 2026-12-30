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

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Timer {
    pub id: u64,
    /// Milliseconds since 1970, as in JavaScript.
    pub at: u64,
    /// The user's own words. Empty means the usual ones.
    #[serde(default)]
    pub text: String,
}

// Both are known to ui/timer.js too.
const MOST: usize = 20;
const LONGEST: usize = 30;

/// Adds one and keeps the list in the order they are due.
fn insert(list: &mut Vec<Timer>, at: u64, text: &str) -> Result<(), String> {
    if list.len() >= MOST {
        return Err("too many timers".into());
    }
    let id = list.iter().map(|t| t.id).max().unwrap_or(0) + 1;
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(LONGEST).collect();
    list.push(Timer { id, at, text });
    list.sort_by_key(|t| t.at);
    Ok(())
}

/// Takes out those whose time has come.
fn take_due(list: &mut Vec<Timer>, now: u64) -> Vec<Timer> {
    let (due, later) = list.drain(..).partition(|t| t.at <= now);
    *list = later;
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

    pub fn add(&self, app: &AppHandle, at: u64, text: &str) -> Result<(), String> {
        let mut list = self.0.lock().unwrap();
        let mut next = list.clone();
        insert(&mut next, at, text)?;
        // One that could not be kept is not set at all.
        save(app, &next)?;
        *list = next;
        tell_pages(app, &list)
    }

    pub fn remove(&self, app: &AppHandle, id: u64) -> Result<(), String> {
        let mut list = self.0.lock().unwrap();
        list.retain(|t| t.id != id);
        save(app, &list)?;
        tell_pages(app, &list)
    }

    fn due(&self, app: &AppHandle) -> Vec<Timer> {
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
        let mut list = self.0.lock().unwrap();
        let due = take_due(&mut list, now);
        if !due.is_empty() {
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

    #[test]
    fn hands_over_what_is_due_in_order() {
        let mut list = Vec::new();
        for (at, text) in [(300, "c"), (100, "a"), (200, "b")] {
            insert(&mut list, at, text).unwrap();
        }
        let due: Vec<_> = take_due(&mut list, 200).into_iter().map(|t| t.text).collect();
        assert_eq!(due, ["a", "b"]);
        assert_eq!(list.len(), 1);
        assert!(take_due(&mut list, 299).is_empty());
    }

    #[test]
    fn limits_words_and_number() {
        let mut list = Vec::new();
        insert(&mut list, 1, &format!(" お茶\n {}", "あ".repeat(50))).unwrap();
        assert_eq!(list[0].text.chars().count(), LONGEST);
        assert!(list[0].text.starts_with("お茶 あ"));
        while list.len() < MOST {
            insert(&mut list, 1, "").unwrap();
        }
        assert!(insert(&mut list, 1, "").is_err());
        let mut ids: Vec<_> = list.iter().map(|t| t.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), MOST);
    }
}
