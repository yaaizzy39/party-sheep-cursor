import test from "node:test";
import assert from "node:assert/strict";
import { Brain } from "../ui/brain.js";
import { ACTIONS, ON_STROLL } from "../ui/actions.js";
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
test("steps off the tip of a pointer that rests on it, a little and only once", () => {
  for (const from of [[900, 500], [0, 0], [1919, 0], [0, 1079], [1919, 1079], [900, 1079]])
    for (const dx of [-40, -30, -10, 0, 10, 30, 40]) for (const dy of [-4, -20, -50, -80, -94]) {
      const b = settled();
      run(b, 5, () => ({ x: from[0], y: from[1] }));
      const { x, y } = b, tip = { x: x + dx, y: y + dy }, name = `${from} ${dx},${dy}`;
      run(b, 0.3, () => tip);
      if (Math.abs(dx) < 34) assert.deepEqual([b.x, b.y], [x, y], name);
      run(b, 2, () => tip);
      assert.equal(b.move, "idle");
      assert.ok(Math.abs(tip.x - b.x) > 50 || b.y - tip.y > 94, `${name}: ${tip.x - b.x},${tip.y - b.y}`);
      assert.ok(Math.hypot(b.x - x, b.y - y) < 115, name);
      assert.ok(b.x > 40 && b.x < 1880 && b.y > 90 && b.y < 1080, name);
      const at = [b.x, b.y];
      run(b, 3, () => tip);
      assert.deepEqual([b.x, b.y], at, name);
    }
});
test("is happy when stroked and dizzy when the pointer is shaken", () => {
  const b = settled();
  assert.ok(run(b, 2, (t) => ({ x: b.x + 14 * Math.sin(t * 9), y: b.y - 50 })).seen.has("twirl"));
  const { seen, events } = run(settled(), 2, (t) => ({ x: 900 + 200 * Math.sin(t * 25) }));
  assert.ok(seen.has("dizzy") && !seen.has("twirl"));
  assert.equal(events.filter((e) => e === "dizzy").length, 1);
});
test("stops following once shaken dizzy, until the pointer passes over it", () => {
  const shaken = () => {
    const b = settled();
    // The shaking goes right across the sheep.
    run(b, 1, (t) => ({ x: 900 + 200 * Math.sin(t * 25), y: 520 }));
    assert.equal(b.move, "dizzy");
    const { x, y } = b;
    run(b, 6, () => ({ x: 300, y: 300 }));
    assert.equal(b.move, "idle");
    run(b, 2, (t) => ({ x: 300 + 100 * t, y: 300, left: t === 1 ? 1 : 0 }));
    assert.deepEqual([b.x, b.y], [x, y]);
    return b;
  };
  const near = (b, x) => assert.ok(Math.abs(b.x - x) < 70, String(b.x));
  // Slowly, and so fast that no picture shows the pointer on the sheep.
  for (const seconds of [1, 1 / 60]) {
    const b = shaken(), y = b.y - 40;
    run(b, 1 / 60, () => ({ x: 500, y }));
    run(b, seconds + 3, (t) => ({ x: 500 + 1000 * Math.min(1, (t + 1 / 60) / seconds), y }));
    near(b, 1500);
  }
  // Passing by is not enough.
  const b = shaken(), { x, y } = b;
  run(b, 3, (t) => ({ x: 500 + 1000 * Math.min(1, t), y: y - 150 }));
  assert.deepEqual([b.x, b.y], [x, y]);
  // Neither clicks near by nor a long rest beside it make it leave its place.
  const d = shaken(), at = [d.x, d.y];
  for (const dx of [-100, -38]) {
    run(d, 2, () => ({ x: at[0] + dx, y: at[1] - 97 }));
    const { events } = run(d, 2, (t, i) => ({ x: at[0] + dx, y: dx % 100 ? at[1] - 97 : at[1] - 40, left: i === 30 ? 1 : 0, right: i === 60 ? 1 : 0 }));
    assert.ok(!events.includes("slap"));
    assert.deepEqual([d.x, d.y], at);
  }
  run(d, 1, () => ({ x: at[0] - 38, y: at[1] - 40 }));
  assert.deepEqual([d.x, d.y], at);
  const { seen } = run(d, 90, () => ({ x: at[0] - 38, y: at[1] - 40 }));
  assert.ok(!seen.has("walk") && !seen.has("run") && !d.stroll);
  assert.equal(d.move, "sleep");
  assert.deepEqual([d.x, d.y], at);
  // Once touched it strolls again.
  run(d, 1, (t) => ({ x: at[0] + 100 * t - 50, y: at[1] - 40 }));
  assert.ok(run(d, 45, () => ({ x: at[0] + 50, y: at[1] - 40 })).seen.has("walk") && d.stroll);
  // Taking it along by a drag from near by also does it.
  const c = shaken();
  const from = c.x - 60;
  run(c, 1, () => ({ x: from, y: c.y - 40 }));
  run(c, 1, (t) => ({ x: from - 200 * t, y: 500, down: true }));
  assert.equal(c.move, "tug");
  run(c, 4, () => ({ x: 300 }));
  near(c, 300);
});
test("sits, falls asleep and wakes up", () => {
  const b = settled();
  b.off = ["stroll"];
  const { seen, events } = run(b, 60);
  assert.ok(seen.has("sit") && seen.has("lieDown"));
  assert.equal(b.move, "sleep");
  assert.deepEqual(events, []);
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
test("moves exactly with the pointer while dragging, right after the click", () => {
  // On a winding way it changes its hold little by little, while the pointer goes some 25 pixels at a time.
  for (const [tip, drift] of [
    [(t) => ({ x: 900 + 900 * t, y: 500 }), 0.1],
    [(t) => ({ x: 900, y: 500 + 600 * t }), 0.1],
    [(t) => ({ x: 900 + 900 * t, y: 500 + 200 * Math.sin(9 * t) }), 2],
  ]) {
    const b = settled();
    let before = null, at;
    run(b, 0.8, (t, i) => {
      // `at` is what the sheep has just reacted to. Once settled, it keeps its distance to the pixel.
      if (at && i > 3) assert.equal(b.move, "tug");
      if (at && t > 0.5) {
        const gap = [b.x - at.x, b.y - at.y];
        if (before) assert.ok(Math.hypot(gap[0] - before[0], gap[1] - before[1]) < drift);
        before = gap;
      }
      at = tip(t);
      return { ...at, down: true, left: i === 0 ? 1 : 0 };
    });
    // Letting go during a fast movement does not leave it behind either.
    const { x, y } = b.grip;
    run(b, 1 / 60, () => ({ x: 1700, y: 600 }));
    assert.equal(b.move, "idle");
    assert.deepEqual([b.x, b.y], [1700 + x, 600 + y]);
  }
});
test("walks along while dragging, backwards when towed away, and stands when the pointer rests", () => {
  for (const way of [1, -1]) {
    const b = settled(), feet = { legL: 0, legR: 0 };
    run(b, 1.5, (t) => {
      if (t > 0.3) for (const leg in feet) feet[leg] = Math.max(feet[leg], b.pose[leg].y);
      return { x: 900 + way * 200 * t, down: true };
    });
    assert.ok(feet.legL > 5 && feet.legR > 5);
    // It is on the right of the pointer, facing left.
    assert.equal(Math.sign(b.haul.t), -way);
    const x = 900 + way * 300;
    run(b, 1, () => ({ x, down: true }));
    const { t } = b.haul;
    run(b, 1, () => ({ x, down: true }));
    assert.equal(b.move, "tug");
    assert.ok(Math.abs(b.haul.t - t) < 0.01 && b.pose.legL.y < 0.1 && b.pose.legR.y < 0.1);
  }
});
test("holds the very tip with both hands while dragging up or down, also in a pause", () => {
  for (const side of [1, -1]) for (const way of [1, -1]) {
    const b = settled();
    if (side < 0) run(b, 3, () => ({ x: 1200 }));
    assert.equal(b.side, side);
    const from = side < 0 ? 1200 : 900;
    let tip = null;
    run(b, 2, (t) => {
      if (t > 0.6) for (const arm of ["armL", "armR"]) {
        const hand = handAt(b, arm);
        assert.ok(Math.hypot(hand.x - tip.x, hand.y - tip.y) < 5, `${side} ${way} ${arm}: ${hand.x - tip.x},${hand.y - tip.y}`);
      }
      tip = { x: from, y: 500 + way * 200 * Math.min(t, 1.2) };
      return { ...tip, down: true };
    });
  }
});
// Whether the sheep covers any of the lines from a to b.
const covers = (b, from, to) =>
  b.x + 42 > Math.min(from.x, to.x) && b.x - 42 < Math.max(from.x, to.x) && b.y > Math.min(from.y, to.y) - 15 && b.y - 95 < Math.max(from.y, to.y) + 15;
test("keeps out of the way while text is selected, waits there and comes back", () => {
  for (const [x, y] of [[900, 500], [900, 20], [900, 1060], [30, 500], [1890, 500], [10, 10]])
    for (const [ex, ey] of [[300, 0], [-300, 0], [200, 200], [-200, 200], [200, -200], [-200, -200], [0, 300]]) {
      const from = { x, y }, to = { x: Math.min(1919, Math.max(0, x + ex)), y: Math.min(1079, Math.max(0, y + ey)) };
      if (Math.hypot(to.x - x, to.y - y) < 50) continue;
      const b = settled(), name = JSON.stringify([from, to]);
      run(b, 3, () => from);
      const at = (t) => ({ x: x + (to.x - x) * Math.min(1, t), y: y + (to.y - y) * Math.min(1, t) });
      const { seen } = run(b, 3, (t, i) => ({ ...at(t), left: i ? 0 : 1, down: true, text: true }));
      assert.ok(!seen.has("tug"), name);
      assert.ok(!covers(b, from, to), name);
      const place = [b.x, b.y];
      run(b, 1, () => ({ ...to, down: true, text: true }));
      assert.deepEqual([b.x, b.y], place, name);
      assert.equal(b.move, "idle");
      run(b, 3, () => to);
      assert.ok(Math.hypot(b.x - to.x, b.y - to.y) < 170, name);
    }
});
test("stays far away or dizzy while text is selected, and holds on if that is turned off", () => {
  const drag = (t) => ({ x: 900 + 200 * Math.min(1, t), down: true, text: true });
  let b = settled();
  Object.assign(b, { off: ["follow"], x: 300, y: 900 });
  run(b, 2, drag);
  assert.deepEqual([b.x, b.y], [300, 900]);
  b = settled();
  Object.assign(b, { lost: true, x: 300, y: 900 });
  run(b, 2, drag);
  assert.deepEqual([b.x, b.y, b.lost], [300, 900, true]);
  b = settled();
  b.off = ["select"];
  assert.ok(run(b, 2, drag).seen.has("tug"));
});
test("a drag interrupts other moves and shaking does not end it", () => {
  for (const name of ["twirl", "dizzy", "call", "wake"]) {
    const b = settled();
    b.ask(name);
    run(b, 0.2, (t) => ({ x: 900 + 300 * t, down: true }));
    assert.equal(b.move, "tug", name);
  }
  const b = settled(), { seen } = run(b, 2, (t) => ({ x: 900 + 200 * Math.sin(t * 25), down: true }));
  assert.ok(!seen.has("dizzy"));
  assert.equal(b.move, "tug");
});
test("a click that hardly moves is still a slap", () => {
  const { seen, events } = run(settled(), 1, (t, i) => ({ x: 900 + Math.min(i, 5), left: i ? 0 : 1, down: i < 20 }));
  assert.ok(!seen.has("tug"));
  assert.equal(events.filter((e) => e === "slap").length, 1);
});
test("waits with the system and calls on a middle click", () => {
  const b = settled();
  run(b, 1, () => ({ waiting: true }));
  assert.equal(b.move, "loading");
  assert.ok(run(b, 1, (t, i) => ({ middle: i ? 0 : 1 })).events.includes("call"));
});
// Presses a key every so many pictures.
const every = (n) => (t, i) => ({ keys: i % n ? 0 : 1 });
test("types along, a tap for each press, and stops after a pause", () => {
  const b = settled();
  assert.ok(run(b, 1.5, every(20)).seen.has("type"));
  assert.equal(b.move, "type");
  run(b, 0.7);
  const from = b.t;
  run(b, 0.6, (t, i) => ({ keys: i ? 0 : 1 }));
  assert.ok(Math.abs((b.t - from) * MOVES.type.taps - 1) < 1e-6);
  run(b, 2);
  assert.equal(b.move, "idle");
  assert.ok(!run(settled(), 2, (t, i) => ({ keys: i < 2 ? 1 : 0 })).seen.has("type"));
});
test("stays awake while typing, wakes up from it, and still follows and steps aside", () => {
  const b = settled();
  b.off = ["stroll"];
  assert.ok(!run(b, 60, every(12)).seen.has("lieDown"));
  run(b, 60);
  assert.equal(b.move, "sleep");
  assert.ok(run(b, 5, every(12)).seen.has("wake"));
  assert.equal(b.move, "type");
  assert.ok(run(b, 4, (t, i) => ({ x: 300, ...every(12)(t, i) })).seen.has("run"));
  assert.equal(b.move, "type");
  const tip = { x: b.x, y: b.y - 40 };
  run(b, 3, (t, i) => ({ ...tip, ...every(12)(t, i) }));
  assert.ok(Math.abs(b.x - tip.x) > 50);
});
test("keeps off the line that is being typed, stays there in a pause and comes back to the pointer", () => {
  for (const [x, y] of [[900, 500], [900, 20], [900, 1060], [30, 500], [1700, 500], [10, 10]])
    for (const down of [0, 40]) {
      const b = settled(), name = JSON.stringify([x, y, down]);
      run(b, 4, () => ({ x, y }));
      const caret = (t) => ({ x: Math.min(1900, x + 60 * t), top: y - 10 + down, bottom: y + 10 + down });
      run(b, 6, (t, i) => {
        const at = caret(t);
        if (t > 2 && !b.going) assert.ok(b.x - 42 >= at.x || b.x + 42 <= x || b.y <= at.top || b.y - 95 >= at.bottom, name);
        return { x, y, caret: at, ...every(10)(t, i) };
      });
      assert.equal(b.move, "type", name);
      const place = [b.x, b.y];
      run(b, 5, () => ({ x, y }));
      assert.deepEqual([b.x, b.y], place, name);
      run(b, 4, () => ({ x: 900, y: 800 }));
      assert.ok(Math.abs(b.x - 900) < 105 && Math.abs(b.y - 850) < 50, name);
    }
});
test("does not mind typing elsewhere, and stays when dizzy or without a known place", () => {
  for (const [lost, caret] of [[false, { x: 300, top: 200, bottom: 220 }], [false, null], [true, { x: 940, top: 490, bottom: 510 }]]) {
    const b = settled(), place = [b.x, b.y];
    b.lost = lost;
    run(b, 3, (t, i) => ({ caret, ...every(10)(t, i) }));
    assert.deepEqual([b.x, b.y], place);
  }
});
test("does not do what is turned off", () => {
  const tries = {
    follow: ["run", 3, () => ({ x: 200 })],
    aside: ["walk", 3, (t, i, b) => ({ x: b.x, y: b.y - 40 })],
    twirl: ["twirl", 2, (t, i, b) => ({ x: b.x + 14 * Math.sin(t * 9), y: b.y - 50 })],
    dizzy: ["dizzy", 2, (t) => ({ x: 900 + 200 * Math.sin(t * 25) })],
    loading: ["loading", 1, () => ({ waiting: true })],
    slapLeft: ["slapLeft", 1, (t, i) => ({ left: i ? 0 : 1 })],
    slapRight: ["slapRight", 1, (t, i) => ({ right: i ? 0 : 1 })],
    call: ["call", 1, (t, i) => ({ middle: i ? 0 : 1 })],
    roll: ["roll", 1, (t, i) => ({ wheel: i ? 0 : 1 })],
    tug: ["tug", 1, (t) => ({ x: 900 + 150 * t, down: true })],
    select: ["walk", 1, (t) => ({ x: 900 + 150 * t, down: true, text: true })],
    type: ["type", 2, every(10)],
    dodge: ["walk", 2, (t, i) => ({ ...every(10)(t, i), caret: { x: 940, top: 490, bottom: 510 } })],
    sit: ["sit", 10, () => ({})],
    sleep: ["lieDown", 60, () => ({})],
    stroll: ["walk", 40, () => ({})],
  };
  assert.deepEqual(Object.keys(tries).sort(), Object.values(ACTIONS).flatMap(Object.keys).sort());
  for (const [name, [move, seconds, change]] of Object.entries(tries))
    for (const off of [false, true]) {
      const b = settled(), start = { x: b.x, y: b.y };
      b.off = name === "sleep" ? ["stroll"] : [];
      if (off) b.off.push(name);
      assert.equal(run(b, seconds, (t, i) => change(t, i, start)).seen.has(move), !off, `${name} ${off}`);
    }
});
test("without following it stays where it is, and can be led from near by", () => {
  const b = settled(), { x, y } = b;
  b.off = ["follow"];
  run(b, 3, (t, i) => ({ x: 200, y: 200, left: i === 5 ? 1 : 0, down: i > 60 }));
  run(b, 1, (t) => ({ x: 200 + 100 * t, y: 200, down: true }));
  assert.deepEqual([b.x, b.y, b.slaps.length], [x, y, 0]);
  run(b, 1);
  run(b, 2, (t) => ({ x: 900 + 100 * t, down: true }));
  assert.equal(b.move, "tug");
  run(b, 2, () => ({ x: 1100 }));
  assert.equal(b.move, "idle");
  assert.ok(Math.abs(b.x - 1100) < 70);
});
// The same chances every time.
const dice = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const strolling = (seed, off = []) => {
  const b = settled();
  b.random = dice(seed);
  b.off = off;
  run(b, 29);
  assert.ok(b.stroll);
  return b;
};
test("strolls about when nobody does anything, and stays on the screen", () => {
  const b = strolling(7), room = b.room(area, 1), at = [];
  const { seen } = run(b, 900, () => {
    assert.ok(b.x >= room.left - 1 && b.x <= room.right + 1 && b.y >= room.top - 1 && b.y <= room.bottom + 1);
    at.push(b.x);
    return {};
  });
  for (const move of ["walk", "run", "idle", "sit", "roll", "twirl", "call", "type", "dizzy", "lieDown", "sleep", "wake"]) assert.ok(seen.has(move), move);
  assert.ok(Math.max(...at) - Math.min(...at) > 1000);
});
test("on a stroll it leaves out what is turned off, and comes to rest beside the pointer, not on it", () => {
  const b = strolling(3, ["sit", "sleep", ...Object.keys(ON_STROLL).map((name) => `stroll:${name}`)]);
  const { seen } = run(b, 300, () => {
    if (b.move === "idle" && b.stroll.did) assert.ok(Math.hypot(b.x - 900, b.y - 45 - 500) > 120);
    return {};
  });
  assert.deepEqual([...seen].sort(), ["idle", "run", "walk"]);
});
test("what it does on a stroll is set apart from what it does for the user", () => {
  const names = Object.keys(ON_STROLL),
    { seen } = run(strolling(7, names), 900);
  for (const name of names) assert.ok(seen.has(name), name);
  const b = settled();
  b.off = ["stroll:roll"];
  assert.ok(run(b, 1, (t, i) => ({ wheel: i ? 0 : 1 })).seen.has("roll"));
});
test("comes back from a stroll at once, whatever it is doing", () => {
  const met = new Set();
  for (let seed = 1; seed < 60; seed++) {
    const b = strolling(seed);
    run(b, seed * 1.7);
    met.add(b.move);
    run(b, 1 / 60, () => ({ x: 910 }));
    assert.equal(b.stroll, null);
    run(b, 9, () => ({ x: 910, away: 0 }));
    assert.ok(["idle", "sit"].includes(b.move), b.move);
    // Beside the pointer, or right below it.
    assert.ok(Math.hypot(b.x - 910, b.y - 500) < 150, `${b.x},${b.y}`);
  }
  assert.ok(met.size > 5);
});
test("does not stroll while other keys are used or in a full screen, and without following it stays where it got to", () => {
  for (const more of [{ away: 2 }, { fullscreen: true }]) {
    const b = settled();
    assert.ok(!run(b, 44, () => more).seen.has("walk"));
    assert.equal(b.stroll, null);
  }
  const b = strolling(5, ["follow"]);
  run(b, 20);
  run(b, 1 / 60, () => ({ x: 910 }));
  const { x, y } = b;
  run(b, 5, () => ({ x: 910 }));
  assert.deepEqual([b.x, b.y], [x, y]);
});
const rings = (events) => events.filter((e) => e === "timer").length;
test("tells what a timer has to say until the pointer passes over it", () => {
  const b = settled();
  b.tell("tea");
  const { seen, events } = run(b, 2);
  assert.ok(seen.has("tell"));
  assert.equal(rings(events), 1);
  // Not at once: it may have been on its way there.
  run(b, 0.2, (t) => ({ x: 900 + 600 * t, y: 510 }));
  assert.equal(b.notice.what, "tea");
  run(b, 3);
  const { x, y } = b;
  run(b, 0.5, (t) => ({ x: x - 80 + 320 * t, y: y - 40 }));
  assert.equal(b.notice, undefined);
});
test("waits with it for a user who is away, awake and in its place, and rings three times", () => {
  const b = strolling(4);
  run(b, 10);
  b.tell("tea");
  const { seen, events } = run(b, 120, () => ({ away: 500 }));
  assert.equal(b.notice.what, "tea");
  assert.equal(rings(events), 3);
  assert.equal(b.stroll, null);
  assert.ok(!seen.has("sleep"));
  run(b, 31, () => ({ away: 0 }));
  assert.equal(b.notice, undefined);
});
test("tells one thing after the other, and keeps hold of what is dragged", () => {
  const b = settled();
  const drag = (t) => ({ x: 900 + 60 * Math.min(1, 4 * t), down: true, away: 0 });
  run(b, 1, drag);
  assert.equal(b.move, "tug");
  b.tell("one");
  b.tell("two");
  const { seen } = run(b, 5, () => drag(1));
  assert.deepEqual([...seen], ["tug"]);
  assert.equal(b.notice.what, "one");
  run(b, 27, () => ({ x: 960, away: 0 }));
  assert.equal(b.notice.what, "two");
});
test("comes down from the top of the screen for its bubble to fit", () => {
  const b = settled();
  b.above = 80;
  run(b, 4, () => ({ y: 0 }));
  const { y } = b;
  b.tell("tea");
  run(b, 5, () => ({ y: 0, away: 100 }));
  assert.ok(b.y >= 183 && b.y > y, `${b.y}`);
});
test("keeps quiet for a timer without sound, and does not pile up what repeats", () => {
  const b = settled();
  b.tell("one", { id: 1, sound: false });
  const { seen, events } = run(b, 12, () => ({ away: 100 }));
  assert.ok(seen.has("tell"));
  assert.equal(rings(events), 0);
  b.tell("two", { id: 2 });
  b.tell("one again", { id: 1, sound: false });
  assert.deepEqual(b.notices.map((n) => n.what), ["one again", "two"]);
});
