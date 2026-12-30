import test from "node:test";
import assert from "node:assert/strict";
import { clockOf, inMinutes, leftUntil, nextTime, noticeOf } from "../ui/timer.js";

const now = new Date(2026, 11, 31, 15, 30, 20).getTime(),
  at = (...when) => new Date(...when).getTime();

test("finds the next time a clock shows", () => {
  assert.equal(nextTime("15:31", now), at(2026, 11, 31, 15, 31));
  assert.equal(nextTime("15:30", now), at(2027, 0, 1, 15, 30));
  assert.equal(nextTime("00:05", now), at(2027, 0, 1, 0, 5));
  assert.equal(inMinutes(5, now), now + 300000);
});
test("puts times into words", () => {
  assert.equal(clockOf(at(2026, 11, 31, 16, 5), now), "16:05");
  assert.equal(clockOf(at(2027, 0, 1, 9, 0), now), "明日 9:00");
  assert.equal(clockOf(at(2026, 11, 29, 9, 0), now), "12/29 9:00");
  assert.equal(leftUntil(now + 3 * 3600000 + 60000, now), "あと 3 時間 1 分");
  assert.equal(leftUntil(now + 65000, now), "あと 1 分 05 秒");
  assert.equal(leftUntil(now - 5, now), "あと 0 秒");
});
test("the bubble has the usual words if there are none, and tells when it is late", () => {
  assert.deepEqual(noticeOf({ at: now, text: "" }, now), { title: "15:30", text: "時間だよ！" });
  assert.deepEqual(noticeOf({ at: now - 600000, text: "お茶" }, now), { title: "15:20（過ぎています）", text: "お茶" });
});
