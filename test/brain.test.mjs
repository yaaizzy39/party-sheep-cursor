import test from "node:test";
import assert from "node:assert/strict";
import { Brain } from "../ui/brain.js";
import { MOVES } from "../ui/moves.js";
import { add, along, project, turned, vec } from "../ui/space.js";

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
// Where on the screen the middle of a hand is.
function handAt(brain, arm) {
  const p = brain.picture(), { x, y, z } = p[arm],
    at = project(add(along(turned(p.root), vec(x, y + 4, z)), vec(p.root.x, p.root.y, p.root.z)));
  return { x: brain.x + at.x, y: brain.y + at.y };
}
test("slaps the very tip of the pointer, wherever it is", () => {
  const tips = [[900, 500], [860, 540], [940, 460], [1000, 500], [958, 520], [780, 600], [300, 900], [0, 0], [1919, 0], [0, 1079], [1919, 1079], [900, 0], [900, 1079]];
  for (const [button, arm] of [["left", "armL"], ["right", "armR"]])
    for (const [x, y] of tips) for (const wait of [0, 90]) {
      const b = settled();
      let hits = 0;
      run(b, 4, (t, i) => {
        if (b.events.includes("slap")) {
          hits++;
          const hand = handAt(b, arm);
          assert.ok(Math.hypot(hand.x - x, hand.y - y) < 5, `${button} ${x},${y}: ${hand.x},${hand.y}`);
        }
        return { x, y, [button]: i === wait ? 1 : 0 };
      });
      assert.equal(hits, 1);
      assert.equal(b.move, "idle");
      assert.ok(b.x > 40 && b.x < 1880 && b.y > 90 && b.y < 1080);
    }
});
test("slaps a tip that is still moving", () => {
  const b = settled();
  let hits = 0, tip;
  run(b, 1, (t, i) => {
    if (b.events.includes("slap")) {
      hits++;
      const hand = handAt(b, "armL");
      assert.ok(Math.hypot(hand.x - tip.x, hand.y - tip.y) < 5);
    }
    tip = { x: 900 + 300 * t, y: 500 - 100 * t };
    return { ...tip, left: i === 3 ? 1 : 0 };
  });
  assert.equal(hits, 1);
});
test("turns its head to the pointer", () => {
  const b = settled();
  const yaw = () => b.picture().root.yaw + b.picture().head.yaw;
  assert.ok(yaw() < -0.5);
  run(b, 1, () => ({ x: 985, y: 500 }));
  assert.ok(yaw() > 0.1);
  const high = b.picture().head.pitch;
  run(b, 1, () => ({ x: 985, y: 545 }));
  assert.ok(b.picture().head.pitch > high + 0.1);
});
test("shows its back on the way up and turns round to the pointer there", () => {
  const b = settled();
  let back = false;
  run(b, 4, () => {
    if (b.going && Math.abs(b.yaw) > 2 && Math.abs(b.yaw) < 3) back = true;
    return { x: 1400, y: 150 };
  });
  assert.ok(back);
  assert.equal(b.move, "idle");
  assert.ok(b.x < 1400 && Math.sin(b.yaw) > 0 && Math.cos(b.yaw) > 0.5);
});
test("stands below a pointer overhead, with its back to the viewer, and slaps it like that", () => {
  for (const y of [420, 200, 0]) for (const [button, arm] of [["left", "armL"], ["right", "armR"]]) {
    const b = settled(), tip = { x: 950, y };
    run(b, 3, () => tip);
    assert.equal(b.move, "idle");
    assert.ok(Math.abs(b.x - 950) < 40 && b.y - y > 80 && Math.cos(b.yaw) < -0.8, `${y}: ${b.x},${b.y} ${b.yaw}`);
    assert.ok(b.picture().head.pitch < -0.4);
    let hits = 0;
    run(b, 1, (t, i) => {
      if (b.slapping) assert.ok(Math.cos(b.yaw) < -0.8);
      if (b.events.includes("slap")) {
        hits++;
        const hand = handAt(b, arm);
        assert.ok(Math.hypot(hand.x - tip.x, hand.y - tip.y) < 5);
      }
      return { ...tip, [button]: i === 0 ? 1 : 0 };
    });
    assert.equal(hits, 1);
  }
  const b = settled();
  run(b, 3, () => ({ x: 950, y: 300 }));
  run(b, 2, () => ({ x: 900, y: 600 }));
  assert.ok(Math.cos(b.yaw) > 0.5);
});
test("turns with a pointer that passes by instead of backing away", () => {
  const b = settled(), { x } = b;
  run(b, 2, (t) => {
    assert.ok(b.x > x - 2);
    if (900 + 60 * t < x) assert.ok(b.x < x + 2, String(b.x));
    return { x: 900 + 60 * t, y: 500 };
  });
  assert.ok(b.yaw > 0);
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
