// The sheep itself: its shape, worked out from a pose, and how it is painted.
import {
  TAU, vec, times, add, sub, dot, cross, len, unit, clamp, mix, between, smooth, curve,
  project, facing, turned, along,
} from "./space.js";

const SIDES = [1, -1],
  ARM = 25,
  LEG = 17,
  // Everything on the head is in the head's own space, around a point between the wool and the face.
  // The rig puts the loading spinner on this ellipsoid, whose upper part follows the wool.
  SKULL = [22, 29, 22],
  FACE = [
    { x: 0, y: -6, z: 2, r: [17, 15, 15] },
    { x: 0, y: -11, z: 12, r: [14.2, 12, 13] },
  ],
  // Balls of wool: x, y, z, radius. The first two fill the middle.
  WOOL = [
    [0, 17, -7, 13.5],
    [0, 9, -10, 16],
    // The fringe above the eyes
    [0, 15.6, 11.5, 8.2],
    [11.6, 14.6, 8.3, 8],
    [-11.6, 14.6, 8.3, 8],
    // The sides, above and behind the ears
    [18, 11, -3, 8.4],
    [-18, 11, -3, 8.4],
    [15, 3, -12.5, 8.4],
    [-15, 3, -12.5, 8.4],
    // The top
    [6.5, 25, 1, 9],
    [-8, 24.5, -1, 9],
    [15, 21, -7, 8.6],
    [-15.5, 20.5, -8, 8.4],
    [0, 25.5, -10, 9.4],
    // The back
    [10, 17, -20, 9],
    [-10, 16.5, -20, 9],
    [12, 3, -21, 8.6],
    [-12, 3, -21, 8.6],
    [0, 8, -24, 9.4],
    [0, -4, -19, 8.6],
  ],
  EAR = { x: 16, y: 4, z: 0, hang: 2, len: 17, wide: 5.6, thick: 2.6 },
  EYE = { x: 8.3, y: 0.8, z: 13.6, r: [6.6, 6.3, 4.3], out: 0.32, up: 0.3 },
  // Little arcs drawn in some of the balls: from and to, in turns.
  CURLS = {
    2: [0.12, 0.38],
    3: [0.02, 0.24],
    4: [0.3, 0.5],
    5: [0.3, 0.55],
    6: [0.95, 1.2],
    9: [0.02, 0.3],
    10: [0.24, 0.5],
    11: [0.3, 0.5],
    12: [0, 0.2],
    14: [0.05, 0.32],
    15: [0.3, 0.52],
    16: [0.6, 0.85],
    17: [0.65, 0.9],
    18: [0.05, 0.35],
    19: [0.6, 0.9],
  },
  // Thickness of the dark line round the wool.
  INK = 1.25,
  // How fast a surface falls away beside its edge, for comparing depths.
  STEEP = 60;

// An ear is a paddle: widest beyond the middle, with a round end. It is listed from the tip to the root.
// back (pitch) and out (splay) let it droop, a negative splay lifts it.
function ear(s, { pitch, splay }) {
  const n = 8,
    list = [];
  pitch = clamp(pitch, -0.8, 1.6);
  splay = clamp(splay, -0.8, 1.2);
  let { x, y, z } = EAR;
  for (let i = 0; i <= n; i++) {
    const k = i / n,
      a = -0.3 * pitch,
      b = -s * (EAR.hang + 0.42 * pitch + 0.45 * splay + 0.3 * k),
      wide = 0.62 + 0.38 * Math.sin((Math.PI / 2) * Math.min(1, k / 0.65)) - 0.24 * Math.max(0, (k - 0.65) / 0.35) ** 2,
      thick = 0.7 + 0.3 * Math.sin(Math.PI * k);
    list.push({ x: s * x, y, z, a, b, hw: EAR.wide * wide, hh: 2.4 + 1.8 * Math.max(0, (k - 0.5) / 0.5), th: EAR.thick * thick });
    const step = EAR.len / n;
    x -= s * Math.sin(b) * Math.cos(a) * step;
    y += Math.cos(b) * Math.cos(a) * step;
    z += Math.sin(a) * step;
  }
  return list.reverse();
}

// ---- Skeleton ----

// Puts a pose into the scene: places of the joints and the axes of the whole figure and of the head.
function solve(p) {
  const { root } = p,
    axes = turned(root),
    place = (a) => add(along(axes, vec(a.x, a.y - root.pivotY, a.z)), vec(root.x, root.y + root.pivotY, root.z)),
    headAxes = turned(p.head).map((a) => along(axes, a));
  return { axes, headAxes, place, pelvis: place(p.pelvis), chest: place(p.chest), head: place(p.head) };
}
const onHead = (t, x, y, z) => add(t.head, along(t.headAxes, vec(x, y, z)));

// ---- Shape ----

// Every part is a chain of balls {p, r}, or ellipsoids {p, r: [rx, ry, rz], axes}.
const bodyOf = (t) => {
  const up = unit(sub(t.chest, t.pelvis), vec(0, 1, 0)),
    side0 = along(t.axes, vec(1, 0, 0)),
    side = unit(add(side0, up, -dot(side0, up))),
    front = cross(side, up);
  return { up, side, front, axes: [side, up, front] };
};

// A soft limb from `from` to `to`: bends towards `way` when it is too short, and stretches when it is too long.
function limb(from, to, way, length, radii) {
  const line = sub(to, from),
    reach = len(line),
    down = unit(line, vec(0, -1, 0)),
    out = unit(add(way, down, -dot(way, down)), vec(0, 0, 1)),
    bend = 0.5 * Math.sqrt(Math.max(0, length * length - reach * reach)),
    middle = add(between(from, to, 0.5), out, 1.35 * bend),
    thin = clamp(Math.sqrt(length / Math.max(reach, 1)), 0.78, 1),
    n = radii.length - 1;
  return radii.map((r, i) => ({ p: curve(from, middle, to, i / n), r: r * (i === n ? 1 : thin) }));
}

function figure(t, p) {
  const { up, side, front, axes } = bodyOf(t),
    at = (from, x, y, z) => add(add(add(from, side, x), up, y), front, z),
    trunk = [
      { p: at(t.pelvis, 0, -1, 0), r: [11.4, 10.6, 10] },
      { p: at(between(t.pelvis, t.chest, 0.4), 0, 0, 0.4), r: [11.8, 11, 10.2] },
      { p: at(t.chest, 0, 0, 0), r: [9.6, 9, 8.6] },
      { p: at(t.chest, 0, 5, 0), r: [7.4, 6.5, 7] },
    ].map((e) => ({ ...e, axes })),
    hand = (leg) => t.place(vec(leg.x, leg.y + 4, leg.z)),
    arms = SIDES.map((s) => {
      const leg = s > 0 ? p.armL : p.armR,
        list = limb(
          at(t.chest, 6.6 * s, 2.6, 0),
          hand(leg),
          add(add(times(side, s), front, -0.5), up, -0.5),
          ARM,
          [4.8, 4.5, 4.3, 4.3, 4.4, 4.7, 4.9],
        );
      return { s, list };
    }),
    legs = SIDES.map((s) => {
      const leg = s > 0 ? p.legL : p.legR,
        ankle = t.place(vec(leg.x, leg.y + 5, leg.z)),
        list = limb(at(t.pelvis, 5.4 * s, -2, 0), ankle, add(front, side, 0.35 * s), LEG, [6.6, 6.1, 5.6, 5.3, 5.2]),
        // The foot points forwards on the ground and follows the shin in the air.
        shin = unit(sub(ankle, list[2].p), vec(0, -1, 0)),
        ahead = unit(add(along(t.axes, vec(0.25 * s, 0, 1)), shin, 0.9 * clamp(leg.curl, 0, 1)));
      list.push({ p: add(ankle, ahead, 2.6), r: 5 });
      return { s, list };
    }),
    head = (list) => list.map((e) => ({ p: onHead(t, e.x, e.y, e.z), r: e.r, axes: t.headAxes })),
    earShape = (e) => ({ p: onHead(t, e.x, e.y, e.z), r: [e.hw, e.hh, e.th], axes: earAxes(t, e) });
  return {
    trunk,
      arms,
      legs,
      face: head(FACE),
      wool: WOOL.map(([x, y, z, r], i) => ({ p: onHead(t, x, y, z), r, curl: CURLS[i] })),
      eyes: SIDES.map((s) => eyeOf(t, s)),
      ears: SIDES.map((s) => ear(s, s > 0 ? p.earL : p.earR).map(earShape)),
  };
}

function eyeOf(t, s) {
  const [X, Y, Z] = t.headAxes,
    { out, up } = EYE,
    a = s * out,
    to = (x, y, z) => add(add(times(X, x), Y, y), Z, z),
    n = to(Math.sin(a) * Math.cos(up), Math.sin(up), Math.cos(a) * Math.cos(up)),
    right = to(Math.cos(a), 0, -Math.sin(a)),
    top = to(-Math.sin(a) * Math.sin(up), Math.cos(up), -Math.cos(a) * Math.sin(up));
  return { s, p: onHead(t, s * EYE.x, EYE.y, EYE.z), r: EYE.r, axes: [right, top, n] };
}

const earAxes = (t, e) => {
  const [X, Y, Z] = t.headAxes,
    turn = (x, y, z) => {
      const y1 = y * Math.cos(e.a) - z * Math.sin(e.a),
        z1 = y * Math.sin(e.a) + z * Math.cos(e.a),
        x2 = x * Math.cos(e.b) - y1 * Math.sin(e.b),
        y2 = x * Math.sin(e.b) + y1 * Math.cos(e.b);
      return add(add(times(X, x2), Y, y2), Z, z1);
    };
  return [turn(1, 0, 0), turn(0, 1, 0), turn(0, 0, 1)];
};

// Every part on its own, for the outline round the whole figure.
const partsOf = (f) => [
  f.trunk,
  ...[...f.arms, ...f.legs].map(({ list }) => list),
  f.face,
  ...f.eyes.map((e) => [e]),
  ...f.wool.map((e) => [e]),
  ...f.ears,
];

// ---- Paint ----

// Outline of an ellipsoid with the given half axes, sampled by direction so that two can be joined.
const DIRS = Array.from({ length: 28 }, (_, i) => [Math.cos((i / 28) * TAU), Math.sin((i / 28) * TAU)]);
function outline(at, axes) {
  const c = project(at),
    flat = axes.map(project);
  return DIRS.map(([dx, dy]) => {
    const reach = flat.map((a) => a.x * dx + a.y * dy),
      size = Math.hypot(...reach) || 1;
    let { x, y } = c;
    flat.forEach((a, i) => {
      x += (a.x * reach[i]) / size;
      y += (a.y * reach[i]) / size;
    });
    return [x, y, x * dx + y * dy];
  });
}
// Fills round each neighbouring pair, so that a list of outlines becomes one solid limb.
function fill(g, colour, shapes) {
  g.fillStyle = colour;
  g.beginPath();
  const pairs = shapes.length > 1 ? shapes.slice(1).map((b, i) => [shapes[i], b]) : [[shapes[0], shapes[0]]];
  for (const [a, b] of pairs) {
    a.forEach((q, i) => {
      const best = q[2] > b[i][2] ? q : b[i];
      i ? g.lineTo(best[0], best[1]) : g.moveTo(best[0], best[1]);
    });
    g.closePath();
  }
  g.fill();
}

const trace = (g, points) => {
  points.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
  g.closePath();
};
// The points round the outside of a set of points.
const hull = (points) => {
  const list = points.map((q) => [q.x, q.y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
    half = (all) => {
      const out = [];
      for (const q of all) {
        for (let a, b; out.length > 1; out.pop()) {
          [a, b] = out.slice(-2);
          if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        }
        out.push(q);
      }
      return out.slice(0, -1);
    };
  return [...half(list), ...half(list.reverse())];
};
const oval = (e, grow = 0) => {
    const r = typeof e.r === "number" ? [e.r, e.r, e.r] : e.r,
      axes = e.axes || [vec(1, 0, 0), vec(0, 1, 0), vec(0, 0, 1)];
    return outline(
      e.p,
      axes.map((a, i) => times(a, r[i] + grow)),
    );
  },
  chain = (g, colour, list, grow = 0) =>
    fill(
      g,
      colour,
      list.map((e) => oval(e, grow)),
    );

// How near the surface of a group of ellipsoids is at a point of the picture. Beside the group the value
// drops steeply, so that two groups can be compared everywhere. `inside(x, y, grow)` tells whether one is there.
function surface(list, grow = 0) {
  const flat = list.map((e) => {
    const r = typeof e.r === "number" ? [e.r, e.r, e.r] : e.r,
      axes = (e.axes || [vec(1, 0, 0), vec(0, 1, 0), vec(0, 0, 1)]).map((a, i) => project(times(a, r[i] + grow))),
      sum = (a, b) => axes.reduce((all, v) => all + v[a] * v[b], 0),
      xx = sum("x", "x"),
      xy = sum("x", "y"),
      yy = sum("y", "y"),
      xz = sum("x", "depth"),
      yz = sum("y", "depth"),
      det = Math.max(1e-6, xx * yy - xy * xy),
      [a, b, c] = [yy / det, -xy / det, xx / det],
      [u, v] = [a * xz + b * yz, b * xz + c * yz];
    return { c: project(e.p), a, b, d: c, u, v, deep: Math.max(0, sum("depth", "depth") - u * xz - v * yz), size: Math.sqrt(Math.min(xx, yy)) };
  });
  const at = (x, y) => {
    let best = -1e6;
    for (const e of flat) {
      const dx = x - e.c.x,
        dy = y - e.c.y,
        q = e.a * dx * dx + 2 * e.b * dx * dy + e.d * dy * dy,
        far = Math.sqrt(Math.max(1, q)),
        z = e.c.depth + (e.u * dx + e.v * dy) / far + (q < 1 ? Math.sqrt(e.deep * (1 - q)) : -STEEP * e.size * (far - 1));
      if (z > best) best = z;
    }
    return best;
  };
  at.inside = (x, y, more = 0) =>
    flat.some((e) => {
      const dx = x - e.c.x,
        dy = y - e.c.y;
      return e.a * dx * dx + 2 * e.b * dx * dy + e.d * dy * dy < (1 + more / e.size) ** 2;
    });
  return at;
}

// The closed lines round the places in `box` where `over(x, y)` is above zero.
function borders(over, [x0, y0, x1, y1], step) {
  const w = Math.ceil((x1 - x0) / step) + 1,
    h = Math.ceil((y1 - y0) / step) + 1,
    value = new Float64Array(w * h).fill(-1),
    next = new Map(),
    where = new Map();
  for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) value[j * w + i] = over(x0 + i * step, y0 + j * step);
  // The crossing on the side between two neighbouring corners, found by halving.
  const cross = (a, b) => {
    const key = Math.min(a, b) * 2 + (Math.abs(a - b) === 1 ? 0 : 1);
    if (!where.has(key)) {
      let [low, high] = value[a] > 0 ? [b, a] : [a, b];
      const from = [x0 + (low % w) * step, y0 + Math.floor(low / w) * step],
        to = [x0 + (high % w) * step, y0 + Math.floor(high / w) * step];
      let k0 = 0,
        k1 = 1;
      for (let n = 0; n < 6; n++) {
        const k = (k0 + k1) / 2;
        if (over(from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k) > 0) k1 = k;
        else k0 = k;
      }
      where.set(key, [from[0] + (to[0] - from[0]) * k1, from[1] + (to[1] - from[1]) * k1]);
    }
    return key;
  };
  for (let j = 0; j < h - 1; j++)
    for (let i = 0; i < w - 1; i++) {
      const o = j * w + i,
        ring = [o, o + 1, o + 1 + w, o + w],
        on = ring.map((c) => value[c] > 0);
      // Going round the square, a line runs from where the inside ends to where it began.
      for (let k = 0; k < 4; k++) {
        if (!on[k] || on[(k + 1) % 4]) continue;
        let m = k;
        while (on[(m + 3) % 4]) m = (m + 3) % 4;
        next.set(cross(ring[k], ring[(k + 1) % 4]), cross(ring[(m + 3) % 4], ring[m]));
      }
    }
  const lines = [];
  while (next.size) {
    const line = [];
    let [key] = next.keys();
    while (next.has(key)) {
      line.push(where.get(key));
      const to = next.get(key);
      next.delete(key);
      key = to;
    }
    lines.push(line);
  }
  return lines;
}
// Paints only inside the lines.
function within(g, lines, draw) {
  g.save();
  g.beginPath();
  for (const line of lines) trace(g, line);
  g.clip();
  draw();
  g.restore();
}
// Draws those stretches of the lines where `seen(x, y)` holds.
function ink(g, lines, colour, width, seen) {
  g.save();
  g.strokeStyle = colour;
  g.lineWidth = width;
  g.lineCap = g.lineJoin = "round";
  g.beginPath();
  for (const line of lines)
    line.forEach((a, i) => {
      const b = line[(i + 1) % line.length];
      if (!seen((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) return;
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
    });
  g.stroke();
  g.restore();
}

// The keyboard that it types on, in front of it. It slopes towards the viewer, who could not see the keys otherwise.
const BOARD = { wide: 23, from: 17, to: 32, high: 3, slope: 0.75, rows: 3, columns: 9 };
function board(t, { keyboard: { show } }) {
  const { wide, from, to, high, slope } = BOARD,
    middle = (from + to) / 2,
    at = (x, y, z) => project(t.place(vec(x * show, (y + slope * (to - z)) * show, middle + (z - middle) * show))),
    corners = (y) => [at(-wide, y, from), at(wide, y, from), at(wide, y, to), at(-wide, y, to)];
  return { at, top: corners(high), all: hull([...corners(high), at(-wide, 0, to), at(wide, 0, to)]) };
}
function drawBoard(g, t, p, coat) {
  const { at, top, all } = board(t, p),
    { wide, from, to, high, rows, columns } = BOARD,
    fill = (points, colour) => {
      g.fillStyle = colour;
      g.beginPath();
      points.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
      g.closePath();
      g.fill();
    };
  g.beginPath();
  trace(g, all);
  g.lineJoin = "round";
  g.lineWidth = 2 * INK;
  g.strokeStyle = coat.line;
  g.stroke();
  g.fillStyle = "#9C93AB";
  g.fill();
  fill(top, "#D9D3E2");
  const w = (2 * wide - 2) / columns,
    d = (to - from - 2) / rows,
    hands = [p.armL, p.armR].filter((hand) => hand.y < 11);
  for (let row = 0; row < rows; row++)
    for (let i = 0; i < columns; i++) {
      const x = 1 - wide + i * w,
        z = from + 1 + row * d,
        // The keys round a hand that is down light up.
        down = hands.some((hand) => Math.abs(hand.x - x - w / 2) < 0.9 * w && Math.abs(hand.z - z - d / 2) < 0.9 * d);
      fill([at(x + 0.4, high, z + 0.4), at(x + w - 0.4, high, z + 0.4), at(x + w - 0.4, high, z + d - 0.4), at(x + 0.4, high, z + d - 0.4)], down ? "#FF5D8F" : "#FFFFFF");
    }
}

function paint(g, t, p, f, coat, minW) {
  const depth = (q) => project(q).depth,
    { trunk, face, wool } = f,
    edged = (list, edge) => {
      chain(g, coat.edge, list, 0.3);
      chain(g, coat.skin, list, -0.75);
      // The root runs into the body without a line.
      if (edge) chain(g, coat.skin, list.slice(0, 2), 0.5);
    },
    middle = depth(between(t.pelvis, t.chest, 0.5)),
    ahead = facing(t.headAxes[2]),
    headDepth = depth(t.head),
    items = [
      { at: middle, draw: () => chain(g, coat.skin, trunk, 0.4) },
      { at: Math.max(headDepth, depth(t.chest) + (headDepth > middle ? 1 : -99)), draw: head },
    ];
  for (const { list } of f.legs) items.push({ at: depth(list[3].p) - 3, draw: () => edged(list, true) });
  const reach = [];
  for (const { list } of f.arms) {
    const hand = list.at(-1).p,
      from = sub(hand, t.head),
      // A hand in front of the face or raised on the near side is painted over the head.
      over =
        (ahead > -0.1 && dot(from, t.headAxes[2]) > 9 && dot(from, t.headAxes[1]) > -20.5 && len(from) < 38) ||
        // Raised goes by the body too: a head that looks up does not lift arms that trail behind.
        (Math.min(dot(from, t.headAxes[1]), dot(from, t.axes[1])) > -12 && depth(hand) > headDepth + 8);
    reach.push(over ? 1e3 : Math.min(depth(list[4].p), headDepth - 0.5));
    items.push({ at: reach.at(-1), draw: () => edged(list, true) });
  }

  // Under the hands and over the feet.
  if (p.keyboard.show > 0.05) items.push({ at: Math.min(...reach) - 0.01, draw: () => drawBoard(g, t, p, coat) });

  function drawEar(shapes) {
    const [, , n] = shapes[3].axes,
      show = smooth(facing(n), 0.02, 0.2);
    edged(shapes, false);
    if (!show) return;
    // The pink inside lies on the front, from near the tip to the wool.
    const inner = shapes.slice(1).map((e) => ({
      p: add(e.p, e.axes[2], 0.7 * e.r[2]),
      r: [0.54 * e.r[0], 0.6 * e.r[1], 0.3],
      axes: e.axes,
    }));
    g.save();
    g.globalAlpha *= show;
    chain(g, coat.inner, inner);
    g.restore();
  }

  // Face, wool and ears run into each other. Which one is in front is settled point by point, from the
  // shapes themselves, so the lines between them glide along as the head turns and nothing jumps.
  function head() {
    const ahead = (e) => facing(e.axes[2]) > 0.12,
      eyes = (list) => {
        for (const e of list) drawEye(g, t, p, e, coat, minW);
      },
      skin = surface([...face, ...f.eyes], 0.3),
      fleece = surface(wool),
      // The part of the picture that a group of shapes takes up.
      around = (list) => {
        const points = list.flatMap((e) => oval(e, 3)),
          [xs, ys] = [0, 1].map((k) => points.map((q) => q[k]));
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      },
      faceBox = around([...face, ...f.eyes]),
      box = around(wool);
    // An eye that looks away only shows where it bulges out beyond the face.
    eyes(f.eyes.filter((e) => !ahead(e)));
    chain(g, coat.edge, face, 0.3);
    chain(g, coat.skin, face, -0.7);
    eyes(f.eyes.filter(ahead));
    mouth(g, t, p, coat, minW);

    // The ink round the wool goes under it, but never onto the face, which gets its own line below.
    const hair = borders((x, y) => fleece(x, y) - skin(x, y), box, 1.5);
    g.save();
    g.beginPath();
    g.rect(-300, -300, 600, 600);
    for (const line of borders((x, y) => (skin.inside(x, y) ? 1 : -1), faceBox, 1.5)) trace(g, line);
    g.clip("evenodd");
    for (const e of wool) chain(g, coat.line, [e], INK);
    g.restore();
    within(g, hair, () => {
      for (const e of wool) chain(g, coat.fur, [e]);
      curls(g, t, wool, coat);
    });
    ink(g, hair, coat.line, 1.4 * INK, (x, y) => skin.inside(x, y, -0.7) && fleece.inside(x, y, 0.5));

    for (const shapes of f.ears) {
      const flap = surface(shapes, 0.3),
        rest = (x, y) => Math.max(skin(x, y), fleece(x, y)),
        root = borders((x, y) => flap(x, y) - rest(x, y), around(shapes), 1.2);
      within(g, root, () => drawEar(shapes));
      // Where the wool covers the ear.
      ink(g, root, coat.line, 1.4 * INK, (x, y) => flap.inside(x, y, -0.6) && fleece.inside(x, y, 0.5) && fleece(x, y) > skin(x, y));
    }
  }

  items.sort((a, b) => a.at - b.at);
  for (const item of items) item.draw();
}

// The curls lie on the wool itself, so they turn and tilt with the head.
function curls(g, t, list, coat) {
  const centre = onHead(t, 0, 11, -5),
    flat = list.map((e) => ({ ...project(e.p), r: e.r })),
    // Whether another ball of wool lies over this point of a ball.
    covered = (q, own) =>
      flat.some((b) => {
        const d = b.r * b.r - (q.x - b.x) ** 2 - (q.y - b.y) ** 2;
        return b !== own && d > 0 && b.depth + Math.sqrt(d) > q.depth + 0.5;
      });
  g.save();
  g.strokeStyle = coat.curl;
  g.lineCap = "round";
  list.forEach((e, at) => {
    if (!e.curl) return;
    const n = unit(sub(e.p, centre)),
      up = unit(add(t.headAxes[1], n, -dot(t.headAxes[1], n))),
      right = cross(up, n),
      show = smooth(facing(n), 0.25, 0.6);
    if (!show) return;
    const steps = 24,
      [from, to] = e.curl;
    // The longest stretch that is in sight; short scraps would only look like dirt.
    let run = [],
      best = [];
    for (let k = 0; k <= steps; k++) {
      const a = TAU * (from + ((to - from) * k) / steps),
        q = project(
          add(add(add(e.p, right, 0.84 * e.r * Math.cos(a)), up, 0.84 * e.r * Math.sin(a)), n, 0.54 * e.r),
        );
      if (covered(q, flat[at])) run = [];
      else run.push(q);
      if (run.length > best.length) best = run;
    }
    const width = 1.1 * show * smooth(best.length / (steps + 1), 0.3, 0.7);
    if (width < 0.1) return;
    g.lineWidth = width;
    g.beginPath();
    best.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
    g.stroke();
  });
  g.restore();
}

// Points on an eyeball, as [across, up] in units of its size; `u` runs outwards.
function onEye(e) {
  const [right, top, n] = e.axes;
  return ([u, v]) => {
    const w = Math.sqrt(Math.max(0, 1 - u * u - v * v)),
      x = u * e.s,
      q = project(add(add(add(e.p, right, x * e.r[0]), top, v * e.r[1]), n, w * e.r[2])),
      d = add(add(times(right, x / e.r[0]), top, v / e.r[1]), n, w / e.r[2]);
    return { x: q.x, y: q.y, ok: facing(d) > 0 };
  };
}

function drawEye(g, t, p, e, coat, minW) {
  const at = onEye(e),
    { eyes } = p,
    open = clamp(eyes.open, 0, 1.2),
    n = e.axes[2];
  const steps = 36,
    line = (points, width, colour) => {
      g.lineWidth = Math.max(minW, width);
      g.strokeStyle = colour;
      g.lineCap = g.lineJoin = "round";
      g.beginPath();
      let on = false;
      for (const q of points.map(at)) {
        if (q.ok) on ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y);
        on = q.ok;
      }
      g.stroke();
    },
    area = (points, colour) => {
      const list = points.map(at).filter((q) => q.ok);
      if (list.length < 4) return;
      g.fillStyle = colour;
      g.beginPath();
      list.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
      g.closePath();
      g.fill();
    };
  if (eyes.happy > 0.5 || open < 0.12) {
    const bend = eyes.happy > 0.5 ? -0.75 : 0.45;
    line(
      Array.from({ length: 13 }, (_, i) => i / 6 - 1).map((u) => [0.7 * u, bend * (u * u - 0.55) - (eyes.happy > 0.5 ? 0.6 : 0.3)]),
      1.9,
      coat.lid,
    );
    return;
  }
  // The upper lid slopes down to the outside, which gives the sleepy, slightly worried look.
  const lid = (u) => mix(-0.75, 0.24, Math.min(1, open)) + 0.9 * Math.max(0, open - 1) - 0.4 * u * Math.min(1, open),
    ring = (r, x = 0, y = 0, squash = 1) =>
      Array.from({ length: steps }, (_, i) => {
        const a = (i / steps) * TAU,
          u = x + r * Math.cos(a);
        return [u, Math.min(y + r * squash * Math.sin(a), lid(u))];
      });
  // The lid is the cap of the ball above a slanted cut.
  const height = lid(0),
    slope = height - lid(1),
    up = times(e.axes[1], 40),
    cap = Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * TAU,
        c = slope * Math.cos(a),
        m = 1 + c * c,
        r = 1.08 * (height * c + Math.sqrt(Math.max(0, height * height * c * c - m * (height * height - 1)))) / m,
        u = r * Math.cos(a);
      return add(
        add(add(e.p, e.axes[0], u * e.s * e.r[0]), e.axes[1], lid(u) * e.r[1]),
        n,
        r * Math.sin(a) * e.r[2],
      );
    });
  // Below the middle of the eye the cut is narrower than the ball, so the ball above it is added.
  for (let i = 1; i < 8; i++)
    for (let k = 0; k < 20; k++) {
      const v = Math.cos((i / 8) * Math.PI),
        ring = Math.sin((i / 8) * Math.PI),
        u = ring * Math.cos((k / 20) * TAU),
        w = ring * Math.sin((k / 20) * TAU);
      if (v < lid(u)) continue;
      cap.push(
        add(
          add(add(e.p, e.axes[0], 1.08 * u * e.s * e.r[0]), e.axes[1], 1.08 * v * e.r[1]),
          n,
          1.08 * w * e.r[2],
        ),
      );
    }
  if (coat.rim) chain(g, coat.rim, [e], 0.9);
  g.save();
  g.beginPath();
  // A little wider than the eye, so that no rim of white shows round the lid.
  trace(g, oval(e, 0.6));
  g.clip();
  chain(g, coat.eye, [e]);
  g.fillStyle = coat.skin;
  g.beginPath();
  trace(g, hull(cap.flatMap((q) => [q, add(q, up)]).map(project)));
  g.fill();
  if (eyes.dizzy > 0.5) {
    line(
      Array.from({ length: 34 }, (_, i) => {
        const a = (i / 33) * TAU * 2.1 + eyes.phase * e.s,
          r = 0.04 + (0.66 * i) / 33;
        return [r * Math.cos(a), r * Math.sin(a) * 0.95];
      }),
      1.2,
      coat.pupil,
    );
  } else {
    // Small, flat and low, well towards the nose.
    const x = 0.42 * clamp(eyes.lookX, -1, 1) * e.s - 0.38,
      y = 0.26 * clamp(eyes.lookY, -1, 1) - 0.38;
    area(ring(0.27, x, y, 0.74), coat.pupil);
  }
  g.restore();
}

function mouth(g, t, p, coat, minW) {
  const show = smooth(facing(t.headAxes[2]), 0.05, 0.3),
    open = clamp((p.mouth && p.mouth.open) || 0, 0, 1.1),
    lump = (colour, ...shape) => {
      const [x, y, z, ...r] = shape;
      chain(g, colour, [{ p: onHead(t, x, y, z), r, axes: t.headAxes }]);
    },
    // A point on the front of the snout.
    on = (x, y) => {
      const [, { r, y: y0, z: z0 }] = FACE,
        w = Math.sqrt(Math.max(0, 1 - (x / r[0]) ** 2 - ((y - y0) / r[1]) ** 2));
      return project(onHead(t, x, y, z0 + r[2] * w));
    };
  if (!show) return;
  g.save();
  g.globalAlpha *= show;
  if (open > 0.05) {
    const k = Math.sqrt(Math.min(1, open));
    lump(coat.edge, 0, -14.5 - 1.5 * open, 22.2, 5.6 * k + 0.9, 1.6 + 4 * open, 3);
    lump(coat.mouth, 0, -14.5 - 1.5 * open, 22.6, 5.6 * k, 0.8 + 4 * open, 3);
    lump("#F2878C", 0, -16 - 2.8 * open, 23, 3.6 * k, 1.9 * k, 2.4);
  } else {
    const smile = p.eyes.happy > 0.5 ? 1.7 : 1;
    g.strokeStyle = coat.smile;
    g.lineCap = "round";
    g.lineWidth = Math.max(minW, 1.05);
    g.beginPath();
    for (let i = -6; i <= 6; i++) {
      const u = i / 6,
        q = on(4.6 * smile * u, -14.4 + 1.7 * smile * (u * u - 0.5));
      i > -6 ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y);
    }
    g.stroke();
  }
  g.restore();
}

// The part of a pose's picture that the effects hang on to: the top of the head and the mouth.
export const landmarks = (p) => {
  const t = solve(p);
  return { top: project(onHead(t, 0, 36, 0)), mouth: project(onHead(t, 0, -14, 24)), head: project(t.head) };
};

// Draws the sheep with its feet at 0, 0. `g` is scaled already and must be empty: what lies behind is added last.
export function drawSheep(g, p, { coat, border = true, pixel = 1 }) {
  const t = solve(p),
    f = figure(t, p),
    parts = partsOf(f);
  g.save();
  for (const list of parts) chain(g, coat.line, list, INK);
  paint(g, t, p, f, coat, 0.8 * pixel);

  // Light from the upper left.
  g.globalCompositeOperation = "source-atop";
  const c = project(t.head),
    light = g.createRadialGradient(c.x - 14, c.y - 22, 8, c.x, c.y + 6, 74);
  light.addColorStop(0, "rgba(255,255,255,0.10)");
  light.addColorStop(0.35, "rgba(60,30,60,0)");
  light.addColorStop(1, "rgba(60,30,60,0.22)");
  g.fillStyle = light;
  g.fillRect(-300, -300, 600, 600);

  g.globalCompositeOperation = "destination-over";
  if (border) {
    for (const list of parts) chain(g, "#FBF9F5", list, INK + 2.6);
    if (p.keyboard.show > 0.05) {
      g.beginPath();
      trace(g, board(t, p).all);
      g.lineJoin = "round";
      g.lineWidth = 2 * (INK + 2.6);
      g.strokeStyle = "#FBF9F5";
      g.stroke();
    }
  }
  const { alpha, scale } = p.shadow,
    size = 30 * scale,
    ground = g.createRadialGradient(0, 0, 0, 0, 0, size);
  ground.addColorStop(0, `rgba(20,16,40,${0.34 * alpha})`);
  ground.addColorStop(0.55, `rgba(20,16,40,${0.2 * alpha})`);
  ground.addColorStop(1, "rgba(20,16,40,0)");
  g.translate(p.root.x + p.pelvis.x, 1);
  g.scale(1, 0.36);
  g.fillStyle = ground;
  g.fillRect(-size, -size, 2 * size, 2 * size);
  g.restore();
}
