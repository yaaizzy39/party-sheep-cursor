// When a timer is due, and how that is put into words. Both the settings page and the sheep use it.

// Both are known to src-tauri/src/timers.rs too.
export const MOST_TIMERS = 20,
  LONGEST_TEXT = 30,
  USUAL_TEXT = "時間だよ！";

const MINUTE = 60000,
  two = (n) => String(n).padStart(2, "0");

export const inMinutes = (minutes, now = Date.now()) => now + minutes * MINUTE;

// The next time that a clock shows this, "15:30". What has passed today is meant for tomorrow.
export function nextTime(clock, now = Date.now()) {
  const [hours, minutes] = clock.split(":").map(Number),
    at = new Date(now);
  at.setHours(hours, minutes, 0, 0);
  if (at.getTime() <= now) {
    at.setDate(at.getDate() + 1);
    at.setHours(hours, minutes, 0, 0);
  }
  return at.getTime();
}

// "15:30", with the day if that is not today.
export function clockOf(at, now = Date.now()) {
  const [then, today, tomorrow] = [new Date(at), new Date(now), new Date(now)];
  tomorrow.setDate(tomorrow.getDate() + 1);
  const time = `${then.getHours()}:${two(then.getMinutes())}`;
  if (then.toDateString() === today.toDateString()) return time;
  if (then.toDateString() === tomorrow.toDateString()) return `明日 ${time}`;
  return `${then.getMonth() + 1}/${then.getDate()} ${time}`;
}

export function leftUntil(at, now = Date.now()) {
  const all = Math.max(0, Math.ceil((at - now) / 1000)),
    [hours, minutes, seconds] = [Math.floor(all / 3600), Math.floor(all / 60) % 60, all % 60];
  if (hours) return `あと ${hours} 時間 ${minutes} 分`;
  return minutes ? `あと ${minutes} 分 ${two(seconds)} 秒` : `あと ${seconds} 秒`;
}

// What the bubble says. One that came due while the app was closed tells that it is late.
export const noticeOf = ({ at, text }, now = Date.now()) => ({
  title: clockOf(at, now) + (now - at > MINUTE ? "（過ぎています）" : ""),
  text: text || USUAL_TEXT,
});
