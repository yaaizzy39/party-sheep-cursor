import test from "node:test";
import assert from "node:assert/strict";
import { Brain } from "../ui/brain.js";
import { Line } from "../ui/line.js";
import { MOVES } from "../ui/moves.js";

const area = { left: 0, top: 0, right: 1920, bottom: 1080 },
  far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// Leads a line of sheep about; `at(t)` is where the first one is.
function lead(line, seconds, at, count = 3, each = () => {}) {
  for (let i = 0; i <= seconds * 60; i++) {
    const first = { side: 1, move: "idle", t: 0.1, ...at(i / 60) };
    line.step(first, count, area, 1 / 60, 1);
    each(first, i / 60);
    for (const one of line.behind) assert.ok(Number.isFinite(one.x + one.y + one.yaw + one.t) && one.t >= 0 && one.t <= 1 && MOVES[one.move]);
  }
  return line;
}

test("stands in a line from the start, on the screen", () => {
  for (const [x, side] of [[500, 1], [1870, 1], [50, -1]]) {
    const { behind } = lead(new Line(), 0.1, () => ({ x, y: 500, side }));
    assert.equal(behind.length, 3);
    for (const one of behind) assert.ok(one.x > 40 && one.x < 1880 && one.y === 500);
    assert.ok(far(behind[0], { x, y: 500 }) > 50);
  }
});
test("keeps its distances on the way and when it stops", () => {
  const line = lead(new Line(), 4, (t) => ({ x: 300 + 300 * Math.min(t, 3), y: 500 })),
    all = [{ x: 1200, y: 500 }, ...line.behind];
  for (let i = 1; i < 4; i++) assert.ok(Math.abs(far(all[i], all[i - 1]) - 66) < 6, String(far(all[i], all[i - 1])));
  assert.ok(!line.going && line.behind.every((one) => one.move === "idle"));
});
test("everyone turns where the first one turned", () => {
  // To the right, then down.
  const line = new Line();
  lead(line, 5, (t) => ({ x: 300 + 200 * Math.min(t, 2), y: 300 + 200 * Math.max(0, t - 2) }), 3, (_, t) => {
    if (t > 1.5) line.behind.forEach((one) => assert.ok(Math.abs(one.y - 300) < 3 || Math.abs(one.x - 700) < 3, `${one.x}, ${one.y}`));
  });
  assert.ok(line.behind.every((one) => Math.abs(one.x - 700) < 3));
});
test("waits while the first one only wiggles, and does not crowd", () => {
  const line = lead(new Line(), 6, (t) => ({ x: 600 + 20 * Math.sin(9 * t), y: 500 })),
    all = [{ x: 600, y: 500 }, ...line.behind];
  for (let i = 1; i < 4; i++) assert.ok(far(all[i], all[i - 1]) > 40);
});
test("goes straight after one that came back, and never jumps", () => {
  const line = new Line();
  let before = null;
  lead(line, 6, (t) => ({ x: 800 + 400 * Math.sin(2 * Math.min(t, 5)), y: 500 }), 3, () => {
    const now = line.behind.map(({ x, y }) => ({ x, y }));
    before?.forEach((one, i) => assert.ok(far(one, now[i]) < 34));
    before = now;
  });
  assert.ok(!line.going);
});
test("joins in with some moves and not with others", () => {
  assert.equal(lead(new Line(), 1, () => ({ x: 500, y: 500, move: "sleep" })).behind[0].move, "sleep");
  assert.equal(lead(new Line(), 1, () => ({ x: 500, y: 500, move: "slapLeft" })).behind[0].move, "idle");
});
test("the lower one is in front", () => {
  const up = lead(new Line(), 3, (t) => ({ x: 500, y: 900 - 200 * t })),
    down = lead(new Line(), 3, (t) => ({ x: 500, y: 200 + 200 * t }));
  assert.deepEqual(up.order, [3, 2, 1, 0]);
  assert.deepEqual(down.order, [0, 1, 2, 3]);
});
test("members come and go", () => {
  const line = lead(new Line(), 1, () => ({ x: 500, y: 500 }));
  lead(line, 1, () => ({ x: 500, y: 500 }), 1);
  assert.deepEqual([line.behind.length, line.order.length], [1, 2]);
  lead(line, 1, () => ({ x: 500, y: 500 }), 0);
  assert.deepEqual([line.behind.length, line.order, line.going], [0, [0], false]);
});
test("follows a real sheep after the pointer", () => {
  const brain = new Brain({ x: 900, y: 500, area }, 1),
    line = new Line(),
    seen = new Set();
  for (let i = 0; i < 60 * 10; i++) {
    const [x, y] = i < 200 ? [300, 300] : i < 400 ? [1500, 800] : [700, 900];
    brain.step(1 / 60, { x, y, left: 0, right: 0, middle: 0, down: false, wheel: 0, waiting: false, area }, 1);
    line.step(brain, 3, area, 1 / 60, 1);
    for (const one of line.behind) seen.add(one.move);
  }
  assert.ok(seen.has("run") && seen.has("walk") && !line.going);
  const all = [brain, ...line.behind];
  for (let i = 1; i < 4; i++) assert.ok(Math.abs(far(all[i], all[i - 1]) - 66) < 8);
});
test("on a stroll they roll one after the other, all to the end, and then stand", () => {
  const line = new Line(),
    began = [],
    most = [0, 0, 0];
  // The user comes back in the middle of the roll.
  lead(line, 3, (t) => ({ x: 500, y: 500, stroll: t < 1 ? {} : null, move: t > 0.5 && t < 1.5 ? "roll" : "idle", roll: { at: t - 0.5 } }), 3, (_, t) =>
    line.behind.forEach((one, i) => {
      if (one.move !== "roll") return;
      began[i] ??= t;
      most[i] = Math.max(most[i], one.t);
    }),
  );
  began.forEach((t, i) => assert.ok(Math.abs(t - 0.75 - 0.25 * i) < 0.05, String(began)));
  assert.ok(began.length === 3 && most.every((t) => t > 0.9));
  assert.ok(line.behind.every((one) => one.move === "idle"));
});
test("without a stroll only the first one rolls and types", () => {
  for (const move of ["roll", "type"]) lead(new Line(), 2, () => ({ x: 500, y: 500, move, roll: { at: 0.5 } })).behind.forEach((one) => assert.equal(one.move, "idle"));
});
test("a real stroll takes everyone along", () => {
  const brain = new Brain({ x: 900, y: 500, area }, 1),
    line = new Line(),
    seen = new Set();
  let n = 1;
  brain.random = () => (n = (n * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 60 * 400; i++) {
    brain.step(1 / 60, { x: 900, y: 500, left: 0, right: 0, middle: 0, down: false, wheel: 0, waiting: false, area }, 1);
    line.step(brain, 3, area, 1 / 60, 1);
    for (const one of line.behind) {
      seen.add(one.move);
      assert.ok(one.t >= 0 && one.t <= 1 && one.x > 0 && one.x < 1920 && one.y > 0 && one.y < 1080);
    }
  }
  for (const move of ["walk", "run", "sit", "roll", "twirl", "call", "type", "sleep"]) assert.ok(seen.has(move), move);
});
test("sets out, walks and stops without stumbling", () => {
  for (const [speed, gait] of [[60, "walk"], [110, "walk"], [350, "run"]]) {
    const line = new Line(),
      moves = [[], [], []];
    // It gains speed and slows down as the first one does; the pictures do not come quite evenly.
    let x = 300, v = 0;
    for (let i = 0; i < 480; i++) {
      const dt = [0.012, 0.021, 0.017][i % 3];
      v += ((i < 240 ? speed : 0) - v) * (1 - Math.exp(-dt * 10));
      x += v * dt;
      line.step({ side: -1, move: "idle", t: 0, x, y: 500 }, 3, area, dt, 1);
      line.behind.forEach((one, n) => moves[n].at(-1) !== one.move && moves[n].push(one.move));
    }
    for (const list of moves) {
      assert.ok(list.length <= (gait === "run" ? 5 : 3), `${speed}: ${list}`);
      assert.ok(list.includes(gait) && list[0] === "idle" && list.at(-1) === "idle", `${speed}: ${list}`);
    }
  }
});
test("keeps off the line that is being typed, also in a pause, and comes back with the pointer", () => {
  // In the middle, at the top, at the bottom and at both sides of the screen; with the first one in the way or not.
  for (const [px, py, cx, top, unit] of [[900, 500, 940, 520, 1], [900, 500, 1060, 520, 1], [900, 60, 960, 60, 1], [900, 1040, 960, 1040, 1], [60, 500, 100, 520, 1], [1860, 500, 1700, 520, 1], [900, 500, 1000, 520, 1.5]]) {
    const brain = new Brain({ x: px, y: py, area }, unit),
      line = new Line(),
      go = (seconds, more = () => ({})) => {
        for (let i = 0; i < seconds * 60; i++) {
          brain.step(1 / 60, { x: px, y: py, left: 0, right: 0, middle: 0, down: false, wheel: 0, waiting: false, area, ...more(i) }, unit);
          line.step(brain, 3, area, 1 / 60, unit);
        }
      },
      name = `${px},${py} ${cx},${top}`,
      clear = () => {
        const box = { left: cx - 60 * unit, right: cx + 90, top, bottom: top + 20 },
          all = [brain, ...line.behind];
        line.behind.forEach((one, i) => {
          assert.ok(!brain.hides(one, box, 0, unit), `${name} #${i + 2} ${one.x},${one.y}`);
          assert.ok(one.x > 0 && one.x < 1920 && one.y > 50 && one.y < 1080, name);
        });
        for (let a = 1; a < 4; a++) for (let b = 0; b < a; b++) assert.ok(far(all[a], all[b]) > 35 * unit, `${name} ${a} on ${b}`);
      };
    go(3);
    go(3, (i) => ({ keys: i % 10 ? 0 : 1, caret: { x: cx + i / 2, top, bottom: top + 20 } }));
    clear();
    const at = line.behind.map(({ x, y }) => [x, y]);
    go(10);
    clear();
    assert.deepEqual(line.behind.map(({ x, y }) => [x, y]), at, name);
    assert.ok(!line.going && line.aside);
    go(5, () => ({ x: 960, y: 700 }));
    assert.ok(!line.aside && !line.going);
    const all = [brain, ...line.behind];
    for (let i = 1; i < 4; i++) assert.ok(far(all[i], all[i - 1]) < 66 * unit + 8, name);
  }
});
test("stays in line while typing elsewhere or if that is turned off", () => {
  for (const [off, top] of [[[], 900], [["dodge"], 520]]) {
    const brain = new Brain({ x: 900, y: 500, area }, 1),
      line = new Line();
    brain.off = off;
    for (let i = 0; i < 300; i++) {
      brain.step(1 / 60, { x: 900, y: 500, left: 0, right: 0, middle: 0, down: false, wheel: 0, waiting: false, area, keys: i % 10 ? 0 : 1, caret: { x: 1000, top, bottom: top + 20 } }, 1);
      line.step(brain, 3, area, 1 / 60, 1);
      assert.ok(!line.aside);
    }
  }
});
test("walks loosely: off the line, but near, on the screen and not on top of each other", () => {
  for (const unit of [0.6, 1.5])
    for (let seed = 1; seed <= 12; seed++) {
      const brain = new Brain({ x: 300, y: 500, area }, unit),
        line = new Line(),
        changes = [0, 0, 0];
      let n = seed * 7919, off = 0, before = null;
      line.random = () => (n = (n * 16807) % 2147483647) / 2147483647;
      const go = (seconds, at) => {
        for (let i = 0; i < seconds * 60; i++) {
          const moves = line.behind.map((one) => one.move);
          brain.step(1 / 60, { left: 0, right: 0, middle: 0, down: false, wheel: 0, waiting: false, area, ...at(i / 60) }, unit);
          line.step(brain, 3, area, 1 / 60, unit, true);
          line.behind.forEach((one, k) => {
            if (moves[k] && moves[k] !== one.move) changes[k]++;
            assert.ok(one.x > 20 * unit && one.x < 1920 - 20 * unit && one.y > 90 * unit && one.y < 1080, `${seed}: ${one.x},${one.y}`);
            if (before) assert.ok(far(one, before[k]) < 34 * unit, `${seed}: jumps`);
          });
          before = line.behind.map(({ x, y }) => ({ x, y }));
        }
      };
      // Along a straight way, at a walk.
      go(7, (t) => ({ x: 300 + 200 * t, y: 500 }));
      off = Math.max(...line.behind.map((one) => Math.abs(one.y - brain.y)));
      go(3, () => ({ x: 1700, y: 500 }));
      assert.ok(!line.going);
      assert.ok(changes.every((count) => count <= 24), `${seed}: ${changes}`);
      const all = [brain, ...line.behind];
      for (let a = 1; a < 4; a++) {
        assert.ok(far(all[a], all[a - 1]) < (2.5 * 66 + 112) * unit, `${seed}: too far`);
        for (let b = 0; b < a; b++) assert.ok(far(all[a], all[b]) > 40 * unit, `${seed}: ${a} on ${b}, ${far(all[a], all[b]) / unit}`);
      }
      assert.ok(off > 8 * unit, `${seed}: in line, ${off} ${unit}`);
      // Into a corner.
      go(4, () => ({ x: 1919, y: 1079 }));
      const at = line.behind.map(({ x, y }) => [x, y]);
      go(3, () => ({ x: 1919, y: 1079 }));
      assert.deepEqual(line.behind.map(({ x, y }) => [x, y]), at);
    }
});
