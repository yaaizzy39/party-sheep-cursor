// How the sheep moves. Every move gives a pose for a time `t`, which runs from 0 to 1.
import { TAU, clamp, mix, smooth } from "./space.js";

// ---- Tools ----

const sin = (turns) => Math.sin(TAU * turns),
  cos = (turns) => Math.cos(TAU * turns),
  frac = (x) => x - Math.floor(x),
  ss = (from, to, x) => smooth(x, from, to),
  // A short rise and fall round `at`.
  bump = (t, at, wide) => Math.exp(-(((t - at) / wide) ** 2)),
  // 1 between `from` and `to`, with soft ends of length `soft`.
  win = (t, from, to, soft) => ss(from, from + soft, t) * (1 - ss(to - soft, to, t));

export const clone = (pose) => Object.fromEntries(Object.entries(pose).map(([part, v]) => [part, { ...v }]));
// A copy of a pose with some of its numbers changed.
export const over = (pose, changes) => {
  const q = clone(pose);
  for (const part in changes) Object.assign(q[part], changes[part]);
  return q;
};
export function blend(a, b, k) {
  const q = clone(a);
  for (const part in q)
    for (const key in q[part]) {
      let by = b[part][key] - a[part][key];
      // Whole turns make no difference to where something points.
      if (part === "root" && (key === "yaw" || key === "pitch")) by -= TAU * Math.round(by / TAU);
      q[part][key] = a[part][key] + by * k;
    }
  return q;
}
// Goes through [time, pose] marks. "hit" marks are reached at full speed. `late` lets parts trail behind.
function seq(marks, late = {}) {
  const at = (t) => {
    let i = 1;
    while (i < marks.length - 1 && t > marks[i][0]) i++;
    const [from, a] = marks[i - 1],
      [to, b, hit] = marks[i],
      k = clamp((t - from) / (to - from));
    return blend(a, b, hit ? k * k : k * k * (3 - 2 * k));
  };
  return (t) => {
    const q = at(t);
    for (const part in late) q[part] = at(Math.max(0, t - late[part]))[part];
    return q;
  };
}

// ---- Poses ----

// Lengths are in the sheep's own units; it is about 95 of them tall. `y` of hands and feet is the sole.
const REST = {
  root: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, pivotY: 0 },
  pelvis: { x: 0, y: 0, z: 0 },
  chest: { x: 0, y: 0, z: 0 },
  head: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 },
  earL: { pitch: 0, splay: 0 },
  earR: { pitch: 0, splay: 0 },
  armL: { x: 0, y: 0, z: 0, curl: 0 },
  armR: { x: 0, y: 0, z: 0, curl: 0 },
  legL: { x: 0, y: 0, z: 0, curl: 0 },
  legR: { x: 0, y: 0, z: 0, curl: 0 },
  eyes: { open: 1, lookX: 0, lookY: 0, happy: 0, dizzy: 0, phase: 0 },
  mouth: { open: 0 },
  keyboard: { show: 0 },
  shadow: { alpha: 1, scale: 1 },
};
// How far one cycle of steps carries it.
const STRIDE = { walk: 36, run: 80 },
  // When in a slap the hand lands.
  SLAP_AT = 0.36;
export { SLAP_AT };

const clip = {};

const still = { pitch: 0, splay: 0 },
  STAND = over(REST, {
    pelvis: { x: 0, y: 19, z: 0, roll: 0 },
    chest: { x: 0, y: 34, z: 0.5, roll: 0 },
    head: { x: 0, y: 62, z: 2.5, yaw: 0, pitch: 0, roll: 0 },
    earL: still,
    earR: still,
    armL: { x: 21, y: 14.5, z: 2, curl: 0 },
    armR: { x: -21, y: 14.5, z: 2, curl: 0 },
    legL: { x: 6.4, y: 0, z: 0, curl: 0 },
    legR: { x: -6.4, y: 0, z: 0, curl: 0 },
  }),
  both = (hand) => ({ armL: { ...hand }, armR: { ...hand, x: -hand.x } }),
  feet = (foot) => ({ legL: { ...foot }, legR: { ...foot, x: -foot.x } }),
  // On its bottom, legs out in front and hands on the floor.
  SIT = over(STAND, {
    pelvis: { y: 10.5, z: -5 },
    chest: { y: 25, z: -5 },
    head: { y: 52, z: -1 },
    ...both({ x: 16, y: 0, z: -3 }),
    ...feet({ x: 9, y: 1, z: 13, curl: 0 }),
  }),
  // Asleep like a toddler: cheek on its hands, bottom in the air.
  NAP = over(STAND, {
    pelvis: { y: 14, z: -20 },
    chest: { y: 13, z: -3 },
    head: { y: 29, z: 13, pitch: 0.12, roll: 0.2, yaw: 0.12 },
    ...both({ x: 10, y: 0, z: 25 }),
    ...feet({ x: 8, y: 0, z: -25, curl: 0.4 }),
    earL: { pitch: 0.2, splay: 0.35 },
    earR: { pitch: 0.2, splay: 0.35 },
    eyes: { open: 0 },
  });
const breathe = (q, t, beats = 2) => {
    const b = 0.5 - 0.5 * cos(beats * t);
    q.chest.y += 0.7 * b;
    q.head.y += 1.2 * (0.5 - 0.5 * cos(beats * t - 0.08));
    q.armL.y += q.armL.y > 1 ? 0.8 * b : 0;
    q.armR.y += q.armR.y > 1 ? 0.8 * b : 0;
    return q;
  },
  flick = (q, t, at) => {
    q.earL.splay -= 0.55 * (bump(t, at, 0.022) + 0.7 * bump(t, at + 0.05, 0.022));
    return q;
  };

// Standing about: sways, and once goes up on its toes to see better.
clip.idle = (t) => {
  const q = flick(breathe(clone(STAND), t), t, 0.5),
    peek = win(t, 0.62, 0.84, 0.05);
  q.pelvis.x += 1.1 * sin(t);
  q.chest.x += 0.7 * sin(t);
  q.head.x += 0.4 * sin(t);
  q.head.roll += 0.05 * sin(t - 0.1);
  q.pelvis.y += 1.6 * peek;
  q.chest.y += 2.6 * peek;
  q.head.y += 3.4 * peek;
  for (const [arm, s] of [
    ["armL", 1],
    ["armR", -1],
  ]) {
    q[arm].z += 1.6 * sin(t + (s > 0 ? 0 : 0.5));
    q[arm].x += s * 3 * peek;
    q[arm].y += 3.5 * peek;
  }
  q.eyes.open = 1 - bump(t, 0.3, 0.035) - bump(t, 0.9, 0.03);
  return q;
};

// Sitting: feet wag in turn while the head hums along.
clip.sit = (t) => {
  const q = flick(breathe(clone(SIT), t), t, 0.62);
  q.head.roll += 0.1 * sin(2 * t);
  q.head.x += 1.4 * -sin(2 * t);
  q.chest.x += 0.5 * -sin(2 * t);
  q.legL.y += 5 * Math.max(0, sin(2 * t)) ** 1.5;
  q.legR.y += 5 * Math.max(0, -sin(2 * t)) ** 1.5;
  q.eyes.open = 1 - bump(t, 0.4, 0.035);
  return q;
};

// Waiting: chin in both hands, rocking from side to side.
clip.loading = (t) => {
  const q = breathe(clone(SIT), t),
    lean = win(t, 0.08, 0.46, 0.1) - win(t, 0.56, 0.94, 0.1);
  q.chest.z += 3;
  q.chest.x -= 1.5 * lean;
  q.head.z += 3;
  q.head.x -= 3 * lean;
  q.head.roll += 0.17 * lean;
  for (const [arm, s] of [
    ["armL", 1],
    ["armR", -1],
  ])
    Object.assign(q[arm], { x: 11.5 * s - 3 * lean, y: 30.5 + 1.6 * s * lean, z: 18 });
  q.eyes.lookY = 0.7;
  q.eyes.open = 1 - bump(t, 0.52, 0.035);
  return q;
};

// One foot in a cycle: `duty` is the share of it spent on the ground.
function step(t, stride, duty, high) {
  const q = frac(t),
    half = (stride * duty) / 2;
  if (q < duty) return { z: half - stride * q, y: 0, curl: 0 };
  const x = (q - duty) / (1 - duty);
  return { z: mix(-half, half, ss(0, 1, x)), y: high * Math.sin(Math.PI * x ** 0.85), curl: Math.sin(Math.PI * x ** 0.6) };
}

// Walking: a proud little march that waddles from foot to foot.
clip.walk = (t) => {
  const q = clone(STAND),
    bounce = cos(2 * t - 0.5),
    side = cos(t - 0.27);
  for (const [leg, arm, s, from] of [
    ["legL", "armL", 1, 0],
    ["legR", "armR", -1, 0.5],
  ]) {
    const f = step(t - from, STRIDE.walk, 0.55, 8);
    Object.assign(q[leg], { z: f.z, y: f.y, curl: 0.6 * f.curl });
    // Each arm swings against the leg on its side.
    const swing = -cos(t - from - 0.02);
    q[arm].z = 1 + 13 * swing;
    q[arm].y = 15 + 5 * Math.max(0, swing) ** 1.5 + 1.5 * bounce;
    q[arm].x = s * (16.5 - 1.5 * swing);
  }
  q.pelvis.x = 1.9 * side;
  q.chest.x = 1.2 * side;
  q.head.x = -0.6 * side;
  q.pelvis.y += 1.2 * bounce;
  q.chest.y += 1.5 * bounce;
  q.head.y += 1.9 * cos(2 * t - 0.6);
  q.chest.z += 1.5;
  q.head.z += 2;
  q.head.roll = 0.085 * cos(t - 0.33);
  q.earL.splay = q.earR.splay = -0.12 + 0.22 * cos(2 * t - 0.85);
  return q;
};

// Running: leans in with the arms trailing behind, like a child playing aeroplane.
clip.run = (t) => {
  const q = clone(STAND),
    bounce = cos(2 * t - 0.72);
  for (const [leg, arm, s, from] of [
    ["legL", "armL", 1, 0],
    ["legR", "armR", -1, 0.5],
  ]) {
    const f = step(t - from, STRIDE.run, 0.27, 11);
    Object.assign(q[leg], { x: s * 5.5, z: f.z - 5 * Math.sin(Math.PI * clamp((frac(t - from) - 0.27) / 0.5)), y: f.y, curl: f.curl });
    Object.assign(q[arm], {
      x: s * (17 + 1.5 * sin(2 * t + 0.1)),
      y: 32 + 3 * sin(2 * t + 0.25 * s) + 2 * bounce,
      z: -15,
    });
  }
  q.pelvis.y = 20 + 2.6 * bounce;
  q.pelvis.z = -4;
  q.chest.y = 33.5 + 2.8 * bounce;
  q.chest.z = 6;
  q.head.y = 58 + 3.2 * cos(2 * t - 0.8);
  q.head.z = 14;
  q.head.pitch = -0.02 + 0.05 * cos(2 * t - 0.9);
  q.head.roll = 0.05 * cos(t - 0.3);
  q.earL.splay = q.earR.splay = -0.5 + 0.3 * cos(2 * t - 1.05);
  q.earL.pitch = q.earR.pitch = 0.3;
  q.eyes.open = 1.08;
  q.shadow.scale = 1 - 0.06 * (1 + bounce);
  q.shadow.alpha = 1 - 0.1 * (1 + bounce);
  return q;
};

// Going to bed: sits, yawns with a big stretch, rubs an eye, tips over.
const YAWN = over(SIT, {
    chest: { y: 27 },
    head: { y: 54.5, z: -4, pitch: -0.24 },
    ...both({ x: 30, y: 60, z: 2 }),
    eyes: { open: 0 },
    mouth: { open: 1 },
  }),
  RUB = over(SIT, {
    head: { y: 50, pitch: 0.1, roll: 0.12 },
    armL: { x: 9, y: 44, z: 19 },
    eyes: { open: 0.2 },
  }),
  CRAWL = over(NAP, {
    pelvis: { y: 13, z: -14 },
    chest: { y: 19, z: 1 },
    head: { y: 42, z: 13, pitch: 0.1, roll: 0.05, yaw: 0 },
    ...both({ x: 11, y: 0, z: 21 }),
    ...feet({ x: 10, y: 0, z: -8, curl: 0 }),
    eyes: { open: 0.35 },
  }),
  settle = seq(
    [
      [0, STAND],
      [0.2, SIT],
      [0.24, SIT],
      [0.36, YAWN],
      [0.5, YAWN],
      [0.6, RUB],
      [0.7, RUB],
      [0.84, CRAWL],
      [1, NAP],
    ],
    { earL: 0.02, earR: 0.02 },
  );
clip.lieDown = (t) => {
  const q = settle(t),
    rub = win(t, 0.57, 0.73, 0.04);
  q.armL.y += 2 * rub * sin(26 * t);
  q.armL.x += 1.2 * rub * cos(26 * t);
  return q;
};
const asleep = (t) => {
  const q = clone(NAP),
    b = 0.5 - 0.5 * cos(t);
  q.pelvis.y += 1.6 * b;
  q.chest.y += 1.4 * b;
  q.head.y += 0.9 * (0.5 - 0.5 * cos(t - 0.08));
  q.legR.y += 4 * (bump(t, 0.66, 0.035) + 0.7 * bump(t, 0.74, 0.035));
  return flick(q, t, 0.3);
};
clip.sleep = (t) => asleep(t);

// Getting up: a stretch on tiptoe with both arms in the air, then a shake of the wool.
const REACH = over(STAND, {
    pelvis: { y: 21.5 },
    chest: { y: 38, z: -1 },
    head: { y: 66, z: -1, pitch: -0.2 },
    ...both({ x: 30, y: 74, z: 2 }),
    eyes: { open: 0 },
    mouth: { open: 0.95 },
  }),
  rouse = seq(
    [
      [0, NAP],
      [0.14, over(CRAWL, { eyes: { open: 0.4 } })],
      [0.28, over(SIT, { eyes: { open: 0.45 }, head: { pitch: 0.08 } })],
      [0.33, over(SIT, { eyes: { open: 0.3 }, head: { pitch: 0.12, y: 51 } })],
      [0.48, REACH],
      [0.62, over(REACH, { head: { y: 67, pitch: -0.26 }, ...both({ x: 31, y: 77, z: 0 }) })],
      [0.74, over(STAND, { pelvis: { y: 17 }, chest: { y: 31 }, head: { y: 58 } })],
      [0.82, STAND],
      [1, STAND],
    ],
    { earL: 0.02, earR: 0.02 },
  );
const shake = (q, t, from, to) => {
  const k = win(t, from, to, 0.04),
    beat = (t - from) / (to - from);
  q.head.yaw += 0.34 * k * sin(3.5 * beat);
  q.head.roll += 0.1 * k * sin(3.5 * beat - 0.1);
  q.earL.splay -= 0.5 * k * (0.5 + 0.5 * sin(3.5 * beat - 0.2));
  q.earR.splay -= 0.5 * k * (0.5 - 0.5 * sin(3.5 * beat - 0.2));
  q.eyes.open *= 1 - 0.95 * k;
  return q;
};
clip.wake = (t) => shake(rouse(t), t, 0.76, 0.96);

// The click: a slap on the tip of the pointer. `aim` is where the hand lands; the lower that is, the
// deeper the crouch. With `aim.up` that is overhead: it ducks first and then stretches up.
const CROUCH = over(STAND, {
  pelvis: { y: 11.5, z: 0 },
  chest: { y: 19, z: 12 },
  head: { y: 41, z: 19, pitch: 0.1 },
  ...feet({ x: 10, y: 0, z: -2, curl: 0 }),
  earL: { pitch: 0.2, splay: -0.3 },
  earR: { pitch: 0.2, splay: -0.3 },
});
const slap = (t, hands, aim) => {
  const low = 1 - ss(4, 42, aim.y),
    far = Math.hypot(aim.x, aim.z) || 1,
    [toX, toZ] = [aim.x / far, aim.z / far];
  const up = aim.up || 0,
    down = ss(0, 0.26, t) * (1 - ss(0.62, 1, t)),
    // The arm is swung up behind the head first, then comes down fast.
    raise = ss(0, 0.2, t),
    fall = ss(0.24, SLAP_AT, t),
    lift = ss(0.6, 1, t),
    thud = t < SLAP_AT ? 0 : Math.exp(-(t - SLAP_AT) * 11) * Math.cos((t - SLAP_AT) * 34),
    q = clone(STAND);
  for (const part of ["pelvis", "chest", "head", "earL", "earR", "legL", "legR"])
    for (const key in q[part]) q[part][key] = mix(STAND[part][key], CROUCH[part][key], down * low);
  const wind = raise * (1 - fall) * (1 - up),
    duck = up * raise * (1 - fall),
    stretch = up * fall * (1 - lift);
  // Higher up it leans over to the tip instead.
  const lean = down * (1 - low) * (1 - 0.7 * up);
  for (const [part, by, to] of [
    ["pelvis", 5, 4],
    ["chest", 8, 10],
    ["head", 9, 7],
  ])
    q[part].y += to * stretch - by * duck;
  for (const [part, by] of [
    ["pelvis", 3],
    ["chest", 9],
    ["head", 6],
  ]) {
    q[part].x += by * lean * toX;
    q[part].z += by * lean * toZ;
  }
  q.chest.y += 5 * wind - 1.4 * thud;
  q.chest.z -= 4 * wind;
  q.head.y += 6 * wind - 2.6 * thud;
  q.head.z -= 5 * wind;
  q.head.pitch += -0.14 * wind + 0.08 * thud;
  q.earL.splay -= 0.5 * thud;
  q.earR.splay -= 0.5 * thud;
  for (const [arm, s] of [
    ["armL", 1],
    ["armR", -1],
  ]) {
    const rest = STAND[arm];
    if (hands.includes(arm)) {
      const land = { ...aim, x: aim.x + (hands.length > 1 ? 7 * s : 0) },
        high = { x: mix(s * 17, land.x, 0.5), y: Math.max(68, land.y + 24), z: mix(25, land.z, 0.5) };
      if (up) Object.assign(high, { x: s * 25, y: 34, z: 6 });
      for (const key of ["x", "y", "z"])
        q[arm][key] = mix(mix(mix(rest[key], high[key], raise), land[key], fall), rest[key], lift);
    } else {
      // The other hand rests on the knee.
      for (const [key, to] of [
        ["x", 14 * s],
        ["y", 13],
        ["z", 11],
      ])
        q[arm][key] = mix(rest[key], to, down * low);
    }
  }
  q.eyes.open = 1 + 0.12 * wind - 0.9 * bump(t, SLAP_AT + 0.06, 0.13);
  return q;
};
const FLOOR = { x: 0, y: 0, z: 34 };
clip.slapLeft = (t, aim = { ...FLOOR, x: 4 }) => slap(t, ["armL"], aim);
clip.slapRight = (t, aim = { ...FLOOR, x: -4 }) => slap(t, ["armR"], aim);
clip.slapBoth = (t, aim = FLOOR) => slap(t, ["armL", "armR"], aim);

// Joy: a hopping twirl with both arms up.
clip.twirl = (t) => {
  const q = clone(STAND),
    k = win(t, 0.02, 0.97, 0.1),
    hops = 5,
    beat = frac(hops * t),
    air = 4 * beat * (1 - beat) * k,
    side = Math.floor(hops * t) % 2 ? 1 : -1;
  q.root.yaw = TAU * ss(0.12, 0.86, t);
  q.root.y = 7 * air;
  q.pelvis.y -= 1.8 * k * (1 - air);
  q.chest.y += k * (2 * air - 1.4);
  q.head.y += k * (3 * air - 2);
  q.head.roll = 0.13 * k * sin((hops * t) / 2);
  for (const [leg, arm, s] of [
    ["legL", "armL", 1],
    ["legR", "armR", -1],
  ]) {
    const kick = side === s ? air : 0;
    q[leg].x += s * 6 * kick;
    q[leg].y += 5 * kick;
    q[arm].x = mix(q[arm].x, s * (31 + 2 * air), k);
    q[arm].y = mix(q[arm].y, 66 + 6 * air + 5 * s * sin((hops * t) / 2), k);
    q[arm].z = mix(q[arm].z, 3, k);
  }
  q.earL.splay = q.earR.splay = k * (0.1 - 0.75 * air);
  q.eyes.happy = win(t, 0.06, 0.92, 0.03);
  q.mouth.open = 0.55 * win(t, 0.1, 0.9, 0.06);
  q.shadow.scale -= 0.12 * air;
  q.shadow.alpha -= 0.25 * air;
  return q;
};

// The hard shake: whirls round, drops on its bottom and sits there seeing stars.
const DIZZY = over(SIT, {
    pelvis: { y: 10 },
    chest: { y: 24, z: -6 },
    head: { y: 50, z: -2 },
    ...both({ x: 18, y: 0, z: -9 }),
    ...feet({ x: 13, y: 1, z: 12, curl: 0 }),
  }),
  tumble = seq([
    [0, STAND],
    [0.4, over(STAND, { pelvis: { y: 18 } })],
    [0.47, over(STAND, { pelvis: { y: 22, z: -3 }, chest: { y: 37, z: -7 }, head: { y: 64, z: -9, pitch: -0.2 }, ...both({ x: 26, y: 46, z: 8 }), ...feet({ x: 11, y: 8, z: 12, curl: 0 }) })],
    [0.54, DIZZY, "hit"],
    [0.58, over(DIZZY, { pelvis: { y: 13 }, chest: { y: 27.5 }, head: { y: 54 }, ...feet({ x: 13, y: 5, z: 13, curl: 0 }) })],
    [0.62, DIZZY, "hit"],
    [0.84, DIZZY],
    [0.93, over(STAND, { pelvis: { y: 15, z: 1 }, chest: { y: 28, z: 5 }, head: { y: 54, z: 8 } })],
    [1, STAND],
  ]);
clip.dizzy = (t) => {
  const q = tumble(t),
    spin = win(t, 0.05, 0.45, 0.07),
    reel = win(t, 0.58, 0.86, 0.05),
    turn = 3.2 * t;
  q.root.yaw = TAU * 4 * ss(0, 0.5, t);
  for (const [arm, s] of [
    ["armL", 1],
    ["armR", -1],
  ]) {
    q[arm].x += s * 9 * spin;
    q[arm].y += (17 + 5 * s * sin(2 * turn)) * spin;
  }
  // One foot after the other, to keep its balance.
  q.legL.y += 5 * spin * Math.max(0, sin(9 * t));
  q.legR.y += 5 * spin * Math.max(0, -sin(9 * t));
  q.head.x += 3 * spin * sin(2 * turn) + 5 * reel * sin(turn * 2);
  q.head.z += 3 * reel * cos(turn * 2);
  q.head.roll += 0.14 * spin * sin(2 * turn) - 0.2 * reel * sin(turn * 2);
  q.chest.x += 2 * reel * sin(turn * 2 - 0.05);
  q.eyes.dizzy = t > 0.12 && t < 0.88 ? 1 : 0;
  q.eyes.phase = TAU * 5 * t;
  q.mouth.open = Math.max(0.35 * spin, 0.3 * reel);
  return q;
};

// Scrolling: forward rolls, tucked up and touching the floor with whatever is lowest.
// The whole tuck is lifted by UP and lowered again by the root, or the rig would push the head out
// of it when it is upside down: it never lets a head come near the height of the root.
const UP = 40,
  TUCK = over(STAND, {
    pelvis: { y: 14, z: -7 },
    chest: { y: 27, z: -8 },
    head: { y: 41, z: 8, pitch: 0.85 },
    ...both({ x: 11, y: 12, z: 13 }),
    ...feet({ x: 8, y: 7, z: 9, curl: 0 }),
    earL: { pitch: 0.2, splay: -0.2 },
    earR: { pitch: 0.2, splay: -0.2 },
    eyes: { open: 0 },
  }),
  // Hands to the floor over the head, and the landing.
  DIVE = { ...both({ x: 13, y: 44, z: 27 }) },
  LAND = over(STAND, {
    pelvis: { y: 14, z: -3 },
    chest: { y: 28, z: 1 },
    head: { y: 53, z: 7, pitch: 0.2 },
    ...both({ x: 17, y: 31, z: 20 }),
    ...feet({ x: 9, y: 0, z: 3, curl: 0 }),
    eyes: { open: 0.9 },
  }),
  PIVOT = 25,
  // Balls that stand in for the head: y, z and radius in its own space.
  BUMPS = [
    [13, -5, 19],
    [22, -4, 12.5],
    [15.6, 11.5, 8.2],
    [8, -22, 11.5],
    [-6, 2, 15],
    [-11, 13, 12.5],
  ];
function lowest(q, pitch) {
  const down = (y, z, r) => (y - PIVOT) * Math.cos(pitch) - z * Math.sin(pitch) - r,
    { head, pelvis, chest } = q,
    list = [down(pelvis.y, pelvis.z, 10.8), down(chest.y, chest.z, 9.3)];
  for (const leg of ["armL", "legL"]) list.push(down(q[leg].y + 5, q[leg].z, 5));
  for (const [y, z, r] of BUMPS)
    list.push(
      down(
        head.y + y * Math.cos(head.pitch) - z * Math.sin(head.pitch),
        head.z + y * Math.sin(head.pitch) + z * Math.cos(head.pitch),
        r,
      ),
    );
  return Math.min(...list);
}
clip.roll = (t) => {
  const c = frac(t),
    pitch = TAU * t,
    near = (at, wide) => bump(c, at, wide) + bump(c, at - 1, wide) + bump(c, at + 1, wide),
    open = near(0.94, 0.24),
    dive = near(0.24, 0.17),
    q = clone(TUCK);
  for (const part in LAND)
    for (const key in LAND[part]) q[part][key] = mix(q[part][key], LAND[part][key], open);
  for (const arm in DIVE) for (const key in DIVE[arm]) q[arm][key] = mix(q[arm][key], DIVE[arm][key], dive);
  const floor = lowest(q, pitch);
  for (const part of ["pelvis", "chest", "head", "armL", "armR", "legL", "legR"]) q[part].y += UP;
  q.root.pivotY = PIVOT + UP;
  q.root.pitch = pitch;
  // A little hop between two rolls.
  q.root.y = -floor - PIVOT - UP + 5 * near(0.05, 0.12);
  return q;
};

// The call: hands to the mouth, chin up, "BAA!".
const call = (q, k, loud, clock) => {
  const full = clamp(k),
    shiver = full * loud * Math.sin(clock * 50);
  q.chest.y += 1.6 * k;
  q.head.y += 2.4 * k + 0.4 * shiver;
  q.head.z -= 1 * k;
  q.head.pitch -= 0.2 * k;
  q.head.roll += 0.03 * shiver;
  q.earL.splay = q.earR.splay = mix(q.earL.splay, -0.55 + 0.12 * shiver, full);
  for (const [arm, s] of [
    ["armL", 1],
    ["armR", -1],
  ]) {
    const to = { x: q.head.x + s * 16, y: q.head.y - 22, z: q.head.z + 21 };
    for (const key in to) q[arm][key] = mix(q[arm][key], to[key], full);
  }
  q.mouth.open = Math.max(q.mouth.open, full * (0.62 + 0.38 * loud) * (1 + 0.07 * Math.sin(clock * 41)));
  q.eyes.happy = Math.max(q.eyes.happy, ss(0.3, 0.7, k));
  return q;
};
clip.call = (t) => call(clip.idle(0), win(t, 0.08, 0.86, 0.09), 1 - 0.4 * t, t * 1.1);

// Dragging: holds on with both hands and tugs with its whole weight.
clip.tug = (t) => {
  const pull = 0.5 - 0.5 * cos(2 * t);
  return over(STAND, {
    pelvis: { x: 0.8 * sin(t), y: 14 - 1.5 * pull, z: -3 - 3 * pull },
    chest: { x: 0.6 * sin(t), y: 26 - 1.5 * pull, z: 7 - 6 * pull },
    head: { x: 1.5 * sin(t), y: 51 - 1.5 * pull, z: 10 - 9 * pull, pitch: 0.08 - 0.2 * pull, roll: 0.07 * sin(t) },
    armL: { x: 5, y: 30 - 2 * pull, z: 28 },
    armR: { x: -5, y: 27 - 2 * pull, z: 27 },
    ...feet({ x: 10, y: 0, z: 2, curl: 0 }),
    earL: { pitch: 0, splay: -0.35 * pull },
    earR: { pitch: 0, splay: -0.35 * pull },
    eyes: { open: 1 - 0.7 * pull },
  });
};

// Dragging something that moves: walks along with both hands still on it.
clip.haul = (t) => {
  const bounce = cos(2 * t - 0.5),
    side = cos(t - 0.27),
    q = over(STAND, {
      pelvis: { x: 1.9 * side, y: 17 + 1.2 * bounce, z: -3 },
      chest: { x: 1.2 * side, y: 30 + 1.4 * bounce, z: 4 },
      head: { x: -0.6 * side, y: 56 + 1.7 * cos(2 * t - 0.6), z: 6, roll: 0.07 * cos(t - 0.33) },
      armL: { x: 5, y: 30 + 0.8 * bounce, z: 28 },
      armR: { x: -5, y: 27 + 0.8 * bounce, z: 27 },
    });
  for (const [leg, from] of [
    ["legL", 0],
    ["legR", 0.5],
  ]) {
    const f = step(t - from, STRIDE.walk, 0.55, 9);
    Object.assign(q[leg], { z: f.z, y: f.y, curl: 0.6 * f.curl });
  }
  q.earL.splay = q.earR.splay = -0.15 + 0.22 * cos(2 * t - 0.85);
  return q;
};

// Typing along: sits at a keyboard of its own and hammers on it, one hand up while the other comes down.
const KEYS_AT = [6, -13, 12, -5, 3, -9, 14, -12],
  DESK = over(SIT, {
    pelvis: { y: 11, z: -8 },
    chest: { y: 26, z: -2 },
    head: { y: 53, z: 0, pitch: 0.08 },
    ...feet({ x: 17, y: 1, z: 9, curl: 0 }),
    eyes: { lookY: -0.7 },
    keyboard: { show: 1 },
  });
clip.type = (t) => {
  const q = clone(DESK),
    beat = frac(t) * KEYS_AT.length,
    now = Math.min(KEYS_AT.length - 1, Math.floor(beat)),
    k = beat - now,
    wave = Math.sin(Math.PI * k),
    way = now % 2 ? -1 : 1,
    key = (i) => KEYS_AT[(i + KEYS_AT.length) % KEYS_AT.length];
  for (const [arm, s] of [
    ["armL", 1],
    ["armR", -1],
  ])
    if (s === way) Object.assign(q[arm], { x: key(now), y: mix(20, 8, wave ** 0.7), z: mix(22, 25, wave) });
    else Object.assign(q[arm], { x: mix(key(now - 1), key(now + 1), ss(0, 1, k)) + 17 * s * wave, y: 20 + 26 * wave, z: 22 - 8 * wave });
  q.chest.y -= 0.8 * wave;
  q.head.y -= 1.6 * wave;
  q.head.x += 1.2 * way * wave;
  q.head.roll -= 0.06 * way * wave;
  q.earL.splay = q.earR.splay = -0.3 * wave;
  return q;
};

// Telling the user something looks like calling, but the bubble says something else.
clip.tell = clip.call;

// How long each move takes in seconds. Walking and running go by the distance covered instead,
// and rolling by how far the wheel is turned.
export const MOVES = {
  idle: { seconds: 5.2, loop: true },
  sit: { seconds: 4.4, loop: true },
  loading: { seconds: 3.6, loop: true },
  walk: { stride: STRIDE.walk, loop: true },
  run: { stride: STRIDE.run, loop: true },
  lieDown: { seconds: 5, next: "sleep" },
  sleep: { seconds: 4.2, loop: true },
  wake: { seconds: 3.4 },
  slapLeft: { seconds: 0.5 },
  slapRight: { seconds: 0.5 },
  slapBoth: { seconds: 0.6 },
  twirl: { seconds: 3 },
  dizzy: { seconds: 4.4 },
  roll: { loop: true },
  call: { seconds: 1.3 },
  tell: { seconds: 1.3 },
  tug: { seconds: 1.3, loop: true },
  // Goes by the presses: so many taps in one round.
  type: { taps: KEYS_AT.length, loop: true },
  // Not played by itself: the brain mixes it into the tug.
  haul: { stride: STRIDE.walk, loop: true },
};
for (const name in MOVES) MOVES[name].pose = clip[name];
