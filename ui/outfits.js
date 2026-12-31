// What the sheep can put on. Clothes are solid shapes on the body and the head, so they go along with every move.
import { INK, borders, chain, hull, ink, oval, surface, trace, tube, within } from "./paint.js";
import { TAU, add, along, between, facing, len, mix, project, sub, times, vec } from "./space.js";

// The outfits that come with the app, in the form that character.js makes of a file.
const CARPENTER = {
  name: "大工さん",
  look: { coat: "classic", fur: "#EDA3E8", skin: "" },
  coat: {},
  tunic: {
    color: "#8BE084",
    line: "#4C9A50",
    hem: "ragged",
    length: 0,
    belt: { color: "#8F6040", line: "#583722" },
    buckle: { color: "#FFAE2B", line: "#A8610C" },
  },
  glasses: { frame: "#FFF0D6", lens: "#7050345C", shine: "#FFFFFF4D", size: 1 },
  // The saw on its back.
  pieces: [
    { type: "plate", on: "body", z: -12.5, color: "#BFC3C9", points: [[5.01, 3.72], [-27.99, 24.72], [-34.01, 15.28], [-32.55, 11.5], [-30.34, 12.94], [-28.88, 9.17], [-26.67, 10.61], [-25.21, 6.83], [-23.01, 8.28], [-21.55, 4.5], [-19.34, 5.94], [-17.88, 2.17], [-15.67, 3.61], [-14.21, -0.17], [-12.01, 1.28], [-10.55, -2.5], [-8.34, -1.06], [-6.88, -4.83], [-4.67, -3.39], [-3.21, -7.17], [-1.01, -5.72]] },
    { type: "plate", on: "body", z: -12.5, color: "#80868F", line: "none", points: [[3.49, 2.79], [-28.19, 22.95], [-28.57, 22.36], [3.11, 2.2]] },
    { type: "shape", on: "body", color: "#A86A3A", balls: [[3.32, -1.84, -12.5, 3.6], [11.36, -8.14, -12.5, 3.6]] },
  ],
};
const outfits = new Map([["carpenter", CARPENTER]]);

// Characters that the user has added go by "+" and their id, so that they never clash with the app's own.
export const nameOf = (character) => `+${character.id}`;
export function setCharacters(list) {
  for (const name of [...outfits.keys()]) if (name.startsWith("+")) outfits.delete(name);
  for (const character of list) outfits.set(nameOf(character), character);
}
export const outfitOf = (name) => outfits.get(name);
// How far up from the middle of the head it reaches with what it wears there. The wool alone ends at 36.
export function topOf(name) {
  const heights = (outfits.get(name)?.pieces || [])
    .filter(({ on }) => on === "head")
    .flatMap(({ balls, points }) => (balls ? balls.map((ball) => ball[1] + (ball[4] ?? ball[3])) : points.map(([, y]) => y)));
  return Math.min(64, Math.max(36, ...heights));
}
export const allOutfits = () => [...outfits];

// ---- Shapes ----

// The tunic is a stack of flat rings round the body: how far along from the pelvis to the chest, how much
// further up, and how wide and deep.
const SKIRT = [[0, -1, 12.7, 11.4], [0.3, 0, 12.4, 11]],
  BELT = [[0.22, 0, 12.9, 11.5], [0.44, 0, 12.7, 11.3]],
  TOP = [[0.4, 0, 12.3, 10.9], [0.75, 0, 11.7, 10.3], [1, 1.5, 10.6, 9.5], [1, 5, 8.6, 8]],
  // The ragged edge: so many points, and how far they hang down.
  RAGS = 11,
  HANG = 3.2,
  LENS = { x: 8.8, y: 0.2, z: 20.4, r: 7.7, out: 0.2, up: 0.22 },
  FRAME = 1.7;

// Everything there is to paint for an outfit on one picture, or nothing at all.
// `b` is the body: its joints and axes, and those of the head.
export function dress(name, b, coat) {
  const outfit = outfitOf(name);
  if (!outfit) return null;
  const { tunic, glasses, pieces } = outfit,
    sleeved = !!tunic?.sleeves && tunic.sleeves !== "none",
    { side, up, front } = b,
    at = (from, x, y, z) => add(add(add(from, side, x), up, y), front, z),
    flat = (q) => {
      const { x, y } = project(q);
      return [x, y];
    },
    area = (g, points, colour, edge, width) => {
      g.beginPath();
      trace(g, points);
      g.lineJoin = "round";
      if (edge) Object.assign(g, { strokeStyle: edge, lineWidth: 2 * width }), g.stroke();
      if (colour) (g.fillStyle = colour), g.fill();
    };

  // ---- Tunic ----

  const HEM = tunic && [0, -7 - tunic.length, 13.8, 12.6],
    ring = ([along, more, wide, deep]) => ({ p: at(between(b.pelvis, b.chest, along), 0, more, 0), r: [wide, 0.01, deep], axes: b.axes }),
    [skirt, belt, top] = [tunic ? [HEM, ...SKIRT] : [], BELT, TOP].map((list) => list.map(ring)),
    hem = (turn, down) => flat(at(b.pelvis, HEM[2] * Math.sin(TAU * turn), HEM[1] - down, HEM[3] * Math.cos(TAU * turn))),
    rags = Array.from({ length: tunic?.hem === "ragged" ? RAGS : 0 }, (_, i) => [hem((i - 0.5) / RAGS, -0.5), hem((i - 0.42) / RAGS, 0.6), hem(i / RAGS, HANG), hem((i + 0.42) / RAGS, 0.6), hem((i + 0.5) / RAGS, -0.5)]);
  // Those at the back lie behind the skirt.
  rags.forEach((rag, i) => (rag.front = facing(add(times(front, Math.cos((i / RAGS) * TAU)), side, Math.sin((i / RAGS) * TAU))) > 0));
  const cloth = (g, list, colour, edge) => {
      chain(g, edge, list, 0.35);
      chain(g, colour, list, -0.35);
    };
  function drawBuckle(g) {
    if (facing(front) < 0.05) return;
    const middle = at(between(b.pelvis, b.chest, 0.33), 0, 0, BELT[0][3] + 0.8),
      five = (r) => Array.from({ length: 5 }, (_, i) => flat(at(middle, r * Math.sin((i / 5) * TAU), r * Math.cos((i / 5) * TAU), 0)));
    area(g, five(3.7), tunic.buckle.color, tunic.buckle.line, 0.6);
    area(g, five(1.7), tunic.belt?.color || tunic.color, tunic.buckle.line, 0.4);
  }
  function drawTunic(g) {
    for (const rag of rags) area(g, rag, tunic.color, tunic.line, 0.7);
    const layers = [
      () => {
        // Without a belt it is all of a piece.
        cloth(g, tunic.belt ? skirt : [...skirt, ...top], tunic.color, tunic.line);
        // The rags go on from the skirt without a line.
        for (const rag of rags) if (rag.front) area(g, rag, tunic.color);
      },
      () => tunic.belt && cloth(g, belt, tunic.belt.color, tunic.belt.line),
      () => tunic.belt && cloth(g, top, tunic.color, tunic.line),
    ];
    // The nearer end of the body lies over the other one.
    if (facing(up) < 0) layers.reverse();
    for (const layer of layers) layer();
    if (tunic.buckle) drawBuckle(g);
  }

  // Short sleeves are tubes round the upper arm, up to so far along it. The cuff looks out from under the sleeve.
  const shortSleeve = (list) => [
    ...(tunic.cuff ? [{ ...tunic.cuff, list: tube(list, 3.5, 0.9) }] : []),
    { color: tunic.color, line: tunic.line, list: tube(list, tunic.cuff ? 2.75 : 3.25, 1.5) },
  ];
  // Draws the lines where `seen(x, y)` holds, but no scraps: those would only look like dirt.
  function seam(g, lines, colour, seen) {
    for (const line of lines) {
      const n = line.length,
        on = line.map((a, i) => seen((a[0] + line[(i + 1) % n][0]) / 2, (a[1] + line[(i + 1) % n][1]) / 2)),
        start = on.indexOf(false) + 1;
      Object.assign(g, { strokeStyle: colour, lineWidth: 0.9, lineCap: "round", lineJoin: "round" });
      for (let i = 0; i < n; i++) {
        const run = [line[(start + i) % n]];
        let size = 0;
        for (; i < n && on[(start + i) % n]; i++) {
          const [a, c] = [run.at(-1), line[(start + i + 1) % n]];
          size += Math.hypot(c[0] - a[0], c[1] - a[1]);
          run.push(c);
        }
        if (size < 5) continue;
        g.beginPath();
        run.forEach((q, k) => (k ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])));
        g.stroke();
      }
    }
  }
  // What is nearer is settled point by point, so that nothing jumps as an arm swings or the sheep turns.
  function drawShortSleeve(g, arm) {
    const tubes = shortSleeve(arm),
      shoulder = arm.slice(0, 2),
      root = surface(tube(arm, 1, 2)),
      depths = [tube(arm, arm.length - 1, 0), ...tubes.map(({ list }) => list)].map((list) => surface(list));
    tubes.forEach(({ list, color, line }, i) => {
      const own = depths[i + 1],
        rest = depths.filter((depth) => depth !== own),
        seen = borders((x, y) => own(x, y) - Math.max(...rest.map((depth) => depth(x, y))), around(list.flatMap((e) => oval(e, 3))), 1.2);
      within(g, seen, () => {
        chain(g, line, list, 0.35);
        chain(g, color, list, -0.35);
        if (color === tunic.color) chain(g, color, shoulder, 2);
      });
      // The shoulder runs into the tunic without a line, unless the arm itself is in front of it.
      seam(g, seen, line, (x, y) => own.inside(x, y, 0.3) && (!root.inside(x, y) || depths[0].inside(x, y, 0.6)));
    });
  }

  // ---- Glasses ----

  const size = LENS.r * (glasses?.size || 1),
    lenses = (glasses ? [1, -1] : []).map((s) => {
      const [a, c] = [s * LENS.out, LENS.up],
        turn = (x, y, z) => along(b.headAxes, vec(x, y, z)),
        axes = [
          turn(Math.cos(a), 0, -Math.sin(a)),
          turn(-Math.sin(a) * Math.sin(c), Math.cos(c), -Math.cos(a) * Math.sin(c)),
          turn(Math.sin(a) * Math.cos(c), Math.sin(c), Math.cos(a) * Math.cos(c)),
        ],
        p = b.onHead(s * LENS.x, LENS.y, LENS.z),
        on = (turns, r = size) => add(add(p, axes[0], r * Math.cos(TAU * turns)), axes[1], r * Math.sin(TAU * turns));
      return { s, on, disc: { p, r: [size, size, 0.4], axes }, rim: Array.from({ length: 41 }, (_, i) => on(i / 40)) };
    }),
    // From the lenses to the ears, and over the nose.
    wires = glasses ? [
      ...lenses.map(({ s, on }) => {
        const from = on(s > 0 ? 0.03 : 0.47),
          to = b.onHead(s * 18.5, 3.5, 0);
        return Array.from({ length: 13 }, (_, i) => between(from, to, i / 12));
      }),
      [lenses[0].on(0.47), b.onHead(0, 1.6, LENS.z + 1.6), lenses[1].on(0.03)],
    ] : [],
    // Draws lines in space, but only where they lie before `rest`.
    wire = (g, lines, colour, width, rest) => {
      Object.assign(g, { strokeStyle: colour, lineWidth: width, lineCap: "round", lineJoin: "round" });
      g.beginPath();
      for (const line of lines) {
        const list = line.map(project);
        let on = false;
        for (const q of list) {
          const seen = !rest || q.depth + 0.8 > rest(q.x, q.y);
          if (seen) on ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y);
          on = seen;
        }
      }
      g.stroke();
    },
    frames = [...wires, ...lenses.map(({ rim }) => rim)];

  // ---- Pieces of any shape ----

  const middle = between(b.pelvis, b.chest, 0.5),
    placed = pieces.map((piece) => {
      const head = piece.on === "head",
        put = head ? b.onHead : (x, y, z) => at(middle, x, y, z),
        axes = head ? b.headAxes : b.axes,
        line = piece.line || coat.line;
      return { head, neck: piece.neck, line, color: piece.color, ...(piece.type === "plate" ? plate(piece, put, axes) : solid(piece, put, axes)) };
    }),
    draw = (g, { line, color, paint }) => {
      if (line !== "none") paint(g, line, INK);
      paint(g, color, 0);
    },
    onHead = placed.filter(({ head }) => head),
    // Of what is on the body, only one half is on the side that is seen.
    facesUs = facing(front) >= 0,
    [near, far] = [facesUs, !facesUs].map((ahead) => placed.filter((piece) => !piece.head && !piece.neck && piece.ahead === ahead)),
    // What goes round the neck is parted piece by piece instead, as it is seen from every side.
    [necklace, nape] = [true, false].map((seen) => placed.filter((piece) => piece.neck && piece.outward >= 0 === seen));

  // A row of balls with everything between them.
  function solid({ balls }, put, axes) {
    const list = balls.map(([x, y, z, ...r]) => ({ p: put(x, y, z), r: r.length === 3 ? r : [r[0], r[0], r[0]], axes }));
    return {
      solid: true,
      ahead: balls.reduce((sum, [, , z]) => sum + z, 0) >= 0,
      // How far it lies on our side of the middle of the body.
      outward: balls.reduce((sum, [x, , z]) => sum + facing(add(times(side, x), front, z)), 0),
      paint: (g, colour, grow) => chain(g, colour, list, grow),
      points: () => list.flatMap((e) => oval(e, 3)),
      // Depths are only known for balls, so the gaps are filled with more of them.
      depth: (grow = 0.3) => surface(list.flatMap((e, i) => {
        const next = list[i + 1];
        if (!next) return [e];
        const n = Math.min(8, Math.ceil((2 * len(sub(next.p, e.p))) / Math.max(1.5, Math.min(...e.r, ...next.r))));
        return Array.from({ length: Math.max(1, n) }, (_, k) => ({ p: between(e.p, next.p, k / n || 0), r: e.r.map((r, j) => mix(r, next.r[j], k / n || 0)), axes }));
      }), grow),
    };
  }
  // A flat piece that faces forwards.
  function plate({ points, z }, put, [X, Y]) {
    const corners = points.map(([x, y]) => flat(put(x, y, z)));
    return {
      ahead: z >= 0,
      paint: (g, colour, grow) => area(g, corners, colour, grow && colour, grow),
      points: () => corners.flatMap(([x, y]) => [[x - 3, y - 3], [x + 3, y + 3]]),
      depth() {
        const [o, u, v] = [put(0, 0, z), X, Y].map(project),
          det = u.x * v.y - u.y * v.x;
        // On edge there is nothing to see.
        if (Math.abs(det) < 0.05) return () => -1e7;
        return (x, y) => {
          const [dx, dy] = [x - o.x, y - o.y];
          return o.depth + ((dx * v.y - dy * v.x) * u.depth + (u.x * dy - u.y * dx) * v.depth) / det;
        };
      },
    };
  }
  const around = (points) => {
    const [xs, ys] = [0, 1].map((k) => points.map((q) => q[k]));
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  function drawBody(g) {
    if (tunic) drawTunic(g);
    if (facesUs) for (const piece of near) draw(g, piece);
    for (const piece of necklace) draw(g, piece);
  }

  // The body in its clothes, as far as arms may be behind it.
  let bodyDepth;
  function depthOfBody() {
    const rings = [...skirt, ...top],
      filled = rings.flatMap((e, i) => {
        const next = rings[i + 1] || e,
          n = Math.ceil(len(sub(next.p, e.p)) / 0.8) || 1;
        return Array.from({ length: n }, (_, k) => ({ p: between(e.p, next.p, k / n), r: [mix(e.r[0], next.r[0], k / n), 1.5, mix(e.r[2], next.r[2], k / n)], axes: e.axes }));
      }),
      all = [surface(filled), ...[...near, ...necklace].filter((piece) => piece.solid).map((piece) => piece.depth())];
    return Object.assign((x, y) => Math.max(...all.map((depth) => depth(x, y))), { inside: (x, y, more) => all.some((depth) => depth.inside(x, y, more)) });
  }
  // What is worn over the tunic, like a collar, also lies over the shoulders. Only the arm from the elbow on may
  // come before it. Bare shoulders only go under what is round the neck. Gives how much nearer the arm is there, and nothing where there is no such thing.
  let overTunic;
  function overShoulder(arm) {
    overTunic ||= [...(facesUs && sleeved ? near : []), ...necklace].filter((piece) => piece.solid).map((piece) => piece.depth(piece.line === "none" ? 0 : 0.8 * INK));
    const lower = surface(tube(arm.slice(4), arm.length - 5, 0.9));
    return (x, y) => {
      const depths = overTunic.filter((depth) => depth.inside(x, y)).map((depth) => depth(x, y));
      return depths.length ? { nearer: lower(x, y) - Math.max(...depths), depth: Math.max(...depths) } : null;
    };
  }
  // Paints what is round the neck once more, over the shoulder of an arm that is painted already.
  function overArm(g, arm) {
    if (!necklace.length) return;
    const whole = tube(arm, arm.length - 1, 1),
      own = surface(whole),
      over = overShoulder(arm),
      seen = borders((x, y) => (own.inside(x, y) ? -(over(x, y)?.nearer ?? 1) : -1), around(whole.flatMap((e) => oval(e, 3))), 1.2);
    within(g, seen, () => necklace.forEach((piece) => draw(g, piece)));
  }
  // Paints an arm only where it is nearer than the body.
  function beside(g, arm, paint) {
    bodyDepth ||= depthOfBody();
    const whole = tube(arm, arm.length - 1, 1.5),
      own = surface(whole),
      root = surface(tube(arm, 1, 2)),
      over = overShoulder(arm),
      seen = borders((x, y) => over(x, y)?.nearer ?? own(x, y) - bodyDepth(x, y), around(whole.flatMap((e) => oval(e, 3))), 1.2);
    within(g, seen, paint);
    seam(g, seen, tunic.line, (x, y) => own.inside(x, y, -0.6) && bodyDepth.inside(x, y, -0.3) && !root.inside(x, y));
  }

  return {
    coat: outfit.coat,
    sleeved,
    beside,
    overArm,
    overShoulder,
    // How near the clothes on the body are, and the things on the head.
    bodyDepth: tunic && ((x, y) => (bodyDepth ||= depthOfBody())(x, y)),
    headDepths: () => onHead.filter((piece) => piece.solid).map((piece) => piece.depth()),
    // Arms have a line of their own where they come out of a tunic.
    armholes: !!tunic,
    // What the clothes add to the outline of the figure.
    rim(g, colour, width) {
      for (const { paint } of placed) paint(g, colour, width);
      if (tunic) chain(g, colour, [...skirt, ...top], width);
      if (tunic?.sleeves === "long") for (const { list } of b.arms) chain(g, colour, list.slice(0, 6), width + 0.9);
      if (tunic?.sleeves === "short") for (const arm of b.arms) for (const { list } of shortSleeve(arm.list)) chain(g, colour, list, width);
      for (const rag of rags) area(g, rag, colour, colour, width);
      wire(g, frames, colour, FRAME + 2 * width);
    },
    body: drawBody,
    // Sleeves go over an arm that is painted already. A long one leaves only the hand free, and runs into the tunic without a line.
    arm(g, list) {
      if (tunic?.sleeves === "short") drawShortSleeve(g, list);
      if (tunic?.sleeves !== "long") return;
      const sleeve = list.slice(0, 6);
      chain(g, tunic.line, sleeve, 0.9);
      chain(g, tunic.color, sleeve, 0.1);
      chain(g, tunic.color, sleeve.slice(0, 2), 0.9);
    },
    // The skirt also covers the top of a leg that is in front of the body.
    leg(g, list) {
      if (!tunic) return;
      const shin = list.slice(0, 5).flatMap((e) => oval(e, 1)).map(([x, y]) => ({ x, y }));
      within(g, [hull(shin)], () => drawBody(g));
    },
    // Things on the side turned away are behind everything. Those on a back that is seen may only be covered by the head.
    layers: (head, middle) => [
      { at: -1e3, draw: (g) => [...far, ...nape].forEach((piece) => draw(g, piece)) },
      { at: head > middle ? head - 0.01 : 1e2, draw: (g) => facesUs || near.forEach((piece) => draw(g, piece)) },
    ],
    // `head(x, y)` is how near the head is at a point of the picture.
    face(g, head) {
      const depths = onHead.map((piece) => piece.depth()),
        // How near everything else is.
        rest = (x, y, own) => {
          let best = head(x, y);
          depths.forEach((depth, i) => i !== own && onHead[i].solid && (best = Math.max(best, depth(x, y))));
          return best;
        };
      onHead.forEach((piece, i) => {
        const seen = borders((x, y) => depths[i](x, y) - rest(x, y, i), around(piece.points()), 1.2);
        within(g, seen, () => draw(g, piece));
        // Where something else covers it.
        if (piece.solid && piece.line !== "none")
          ink(g, seen, piece.line, 1.4 * INK, (x, y) => depths[i].inside(x, y, -0.6));
      });
      if (glasses) drawGlasses(g, rest);
    },
  };

  function drawGlasses(g, rest) {
    for (const { disc, on } of lenses) {
      // From behind or from the side there is no glass to see.
      if (Math.abs(facing(disc.axes[2])) < 0.08) continue;
      const near = surface([disc]),
        seen = borders((x, y) => near(x, y) + 0.8 - rest(x, y), around(oval(disc, 2)), 1.2);
      within(g, seen, () => {
        chain(g, glasses.lens, [disc]);
        area(g, [0.3, 0.36, 0.62, 0.56].map((turns) => flat(on(turns, 0.78 * size))), glasses.shine);
      });
    }
    wire(g, frames, coat.line, FRAME + 1.1, rest);
    wire(g, frames, glasses.frame, FRAME, rest);
  }
}
