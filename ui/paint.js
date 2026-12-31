// Tools for painting solid shapes, given as lists of balls {p, r} or ellipsoids {p, r: [rx, ry, rz], axes}.
import { TAU, between, mix, project, times, vec } from "./space.js";

// Thickness of the dark line round the wool.
export const INK = 1.25;
// How fast a surface falls away beside its edge, for comparing depths.
const STEEP = 60;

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

export const trace = (g, points) => {
  points.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
  g.closePath();
};
// The points round the outside of a set of points.
export const hull = (points) => {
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
export const oval = (e, grow = 0) => {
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

// A limb filled up with balls, up to so far along it and so much wider, for telling how near it is.
export const tube = (list, to, wide) =>
  Array.from({ length: 8 * to + 1 }, (_, i) => {
    const [a, b] = [list[Math.floor(i / 8)], list[Math.ceil(i / 8)]],
      k = (i % 8) / 8;
    return { p: between(a.p, b.p, k), r: mix(a.r, b.r, k) + wide };
  });

// How near the surface of a group of ellipsoids is at a point of the picture. Beside the group the value
// drops steeply, so that two groups can be compared everywhere. `inside(x, y, grow)` tells whether one is there.
export function surface(list, grow = 0) {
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
export function borders(over, [x0, y0, x1, y1], step) {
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
export function within(g, lines, draw) {
  g.save();
  g.beginPath();
  for (const line of lines) trace(g, line);
  g.clip();
  draw();
  g.restore();
}
// Draws those stretches of the lines where `seen(x, y)` holds.
export function ink(g, lines, colour, width, seen) {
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
