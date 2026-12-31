// How a timer and its time are put into words. Both the settings page and the sheep use it.
// When it is due is up to src-tauri/src/timers.rs.

// Both are known there too.
export const MOST_TIMERS = 20,
  LONGEST_TEXT = 30,
  USUAL_TEXT = "時間だよ！";

const MINUTE = 60000,
  two = (n) => String(n).padStart(2, "0");

// "15:30", "毎日 15:30", "5 分後" or "5 分ごと".
export function planOf({ kind, minutes, clock, repeat }) {
  if (kind === "minutes") return `${minutes} 分${repeat ? "ごと" : "後"}`;
  return (repeat ? "毎日 " : "") + clock.replace(/^0(?=\d:)/, "");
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
