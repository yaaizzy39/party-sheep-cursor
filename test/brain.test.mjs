import test from "node:test";
import assert from "node:assert/strict";
import { Brain } from "../ui/brain.js";
import { MOVES } from "../ui/moves.js";

const area = { left: 0, top: 0, right: 1920, bottom: 1080 };
// Runs for some seconds; `change(t)` gives what is different from a resting pointer at 900, 500.
function run(brain, seconds, change = () => ({})) {
  const seen = new Set(), events = [];
  for (let i = 0; i < seconds * 60; i++) {
    brain.step(1 / 60, { x: 900, y: 500, left: 0, right: 0, middle: 0, down: false, wheel: 0, waiting: false, area, ...change(i / 60, i) }, 1);
    seen.add(brain.move);
    events.push(...brain.events);
    for (const part of Object.values(brain.picture())) for (const v of Object.values(part)) assert.ok(Number.isFinite(v));
    assert.ok(Number.isFinite(brain.x + brain.y));
  }
  return { seen, events };
}
const settled = () => {
  const b = new Brain({ x: 900, y: 500, area }, 1);
  run(b, 3);
  assert.equal(b.move, "idle");
  return b;
};

test("every move gives numbers and starts where a loop ends", () => {
  for (const [name, move] of Object.entries(MOVES)) {
    for (let t = 0; t <= 1; t += 0.05)
      for (const part of Object.values(move.pose(t))) for (const v of Object.values(part)) assert.ok(Number.isFinite(v), name);
    if (!move.loop) continue;
    const a = move.pose(0), b = move.pose(0.9999);
    for (const part of ["head", "armL", "armR", "legL", "legR", "pelvis"])
      for (const key in a[part]) assert.ok(Math.abs(a[part][key] - b[part][key]) < 0.5, `${name} ${part}.${key}`);
  }
});
test("runs after a far pointer and stops beside it", () => {
  const b = settled(), { seen } = run(b, 5, () => ({ x: 200, y: 800 }));
  assert.ok(seen.has("run") && seen.has("walk"));
  assert.equal(b.move, "idle");
  assert.ok(Math.abs(b.x - 200) < 70 && Math.abs(b.y - 850) < 10);
});
test("stays put for small movements", () => {
  const b = settled(), { x, y } = b;
  run(b, 2, (t) => ({ x: 900 + 10 * Math.sin(t), y: 505 }));
  assert.deepEqual([b.x, b.y], [x, y]);
});
test("stays on the screen in every corner", () => {
  for (const [x, y] of [[0, 0], [1919, 0], [0, 1079], [1919, 1079]]) {
    const b = settled();
    run(b, 6, () => ({ x, y }));
    assert.equal(b.move, "idle", `${x},${y}`);
    assert.ok(b.x > 40 && b.x < 1880 && b.y > 90 && b.y < 1080);
  }
});
test("slaps on a click, once per click", () => {
  const { seen, events } = run(settled(), 3, (t, i) => ({ left: i === 5 ? 1 : 0, right: i === 60 ? 1 : 0 }));
  assert.ok(seen.has("slapLeft") && seen.has("slapRight"));
  assert.equal(events.filter((e) => e === "slap").length, 2);
});
test("is happy when stroked and dizzy when the pointer is shaken", () => {
  const b = settled();
  assert.ok(run(b, 2, (t) => ({ x: b.x + 14 * Math.sin(t * 9), y: b.y - 50 })).seen.has("twirl"));
  const { seen, events } = run(settled(), 2, (t) => ({ x: 900 + 200 * Math.sin(t * 25) }));
  assert.ok(seen.has("dizzy") && !seen.has("twirl"));
  assert.equal(events.filter((e) => e === "dizzy").length, 1);
});
test("sits, falls asleep and wakes up", () => {
  const b = settled(), { seen, events } = run(b, 60);
  assert.ok(seen.has("sit") && seen.has("lieDown"));
  assert.equal(b.move, "sleep");
  assert.ok(events.includes("snore"));
  run(b, 0.2, (t) => ({ x: 903 + 50 * t }));
  assert.equal(b.move, "wake");
  run(b, 4);
  assert.equal(b.move, "idle");
});
test("rolls with the wheel both ways and ends upright", () => {
  for (const way of [1, -1]) {
    const b = settled(), { seen } = run(b, 4, (t, i) => ({ wheel: i < 40 && i % 8 === 0 ? way : 0 }));
    assert.ok(seen.has("roll"));
    assert.equal(b.move, "idle");
    assert.ok(Math.abs(b.pose.root.pitch % (2 * Math.PI)) < 0.01);
  }
});
test("tugs while dragging, and lets go", () => {
  const b = settled();
  run(b, 1, (t) => ({ x: 900 + 150 * t, down: true }));
  assert.equal(b.move, "tug");
  run(b, 3, () => ({ x: 1050 }));
  assert.equal(b.move, "idle");
});
test("waits with the system and calls on a middle click", () => {
  const b = settled();
  run(b, 1, () => ({ waiting: true }));
  assert.equal(b.move, "loading");
  assert.ok(run(b, 1, (t, i) => ({ middle: i ? 0 : 1 })).events.includes("call"));
});
