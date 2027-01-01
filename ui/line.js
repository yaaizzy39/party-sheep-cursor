// The party: sheep that walk behind the first one in a line, each along the way of the one before it.
// Nothing here touches the screen, so test/line.test.mjs can run it on its own.
import { TAU, clamp, mix } from "./space.js";
import { MOVES } from "./moves.js";

// How many may walk behind the first one.
export const MOST_BEHIND = 3;
// Distances are in the sheep's units, as in brain.js.
const GAP = 66, // from one to the next
  LEEWAY = 5, // how much more that gets until one that stands sets out
  FASTEST = 1900, // units per second
  RUN_FROM = 190,
  // A way that is longer than straight ahead by this much is not worth walking, as when the one before it came back.
  DETOUR = { share: 1.6, more: 20 },
  // When they walk loosely, each has whims that change after so many units of its way: how far it strays from the way
  // of the one before it, how much room it leaves, how late it sets out, and where it looks at rest.
  WHIM = { every: [120, 380], stray: 95, gap: [0.9, 2.4], leeway: [5, 110], gaze: 0.8, ease: 90 },
  CROWDED = 0.72, // of the gap: closer than that they do not stand while they walk loosely
  STRICT = { dx: 0, dy: 0, gap: 1, leeway: LEEWAY, gaze: 0 },
  OVERLAP = 6, // how much lower one has to be than another until it is painted over that
  // What those behind join in with while they stand. Anything else is for the first one alone.
  TOGETHER = ["idle", "sit", "lieDown", "sleep", "wake", "twirl"],
  // On a stroll they also do these, one after the other, each so many seconds after the one before it.
  // All are done before the first one may set out again, see `left` in brain.js.
  IN_TURN = ["roll", "call", "type", "dizzy"],
  LATER = 0.25,
  turnBy = (from, to) => to - from - TAU * Math.round((to - from) / TAU);

export class Line {
  constructor() {
    this.behind = []; // x and y are where the feet are, on the screen
    this.order = [0]; // who is painted over whom, the nearest first; 0 is the one that leads
    this.now = 0;
    this.did = []; // what the first one did of late
    this.aside = null; // while they keep off the line that is being typed: `what`: that, `x`, `y`: where the pointer was
    this.room = null; // where they may stray to, while they walk loosely
    this.random = Math.random;
  }
  get going() {
    return this.behind.some((one) => one.going);
  }

  // `brain` is the first sheep, and `area` the screen that it is on. `loose`: not quite in line.
  step(brain, count, area, dt, unit, loose = false) {
    dt = clamp(dt, 0, 0.1);
    this.room = loose ? brain.room(area, unit) : null;
    this.now += dt;
    this.watch(brain);
    while (this.behind.length > count) this.behind.pop();
    while (this.behind.length < count) this.behind.push(this.join(brain, area, unit));
    this.heed(brain, unit);
    this.behind.forEach((one, i) => {
      const before = this.behind[i - 1] || brain;
      if (this.aside) this.clear(one, before, brain, area, dt, unit);
      else this.follow(one, before, brain, dt, unit);
    });
    this.behind.forEach((one, i) => this.stand(one, i, brain));
    this.sort(brain, unit);
  }

  // A new one comes to the end of the line, on the side away from the pointer if there is room.
  join(brain, area, unit) {
    const last = this.behind.at(-1) || brain,
      edge = 46 * unit,
      fits = (x) => x >= area.left + edge && x <= area.right - edge,
      x = [brain.side, -brain.side].map((side) => last.x + side * GAP * unit).find(fits) ?? last.x;
    return { x, y: last.y, yaw: 0, speed: 0, going: false, move: "idle", t: 0, steps: 0, way: [], seen: null, whim: STRICT, left: 0 };
  }

  // Notices when one of them hides the line that is being typed. Like the first one, all then stay out of the way,
  // in a pause too, until the pointer is used again.
  heed(brain, unit) {
    const { last } = brain;
    if (this.aside && (brain.stroll || !brain.may("dodge") || brain.used(this.aside, last, unit))) {
      this.aside = null;
      for (const one of this.behind) Object.assign(one, { to: null, way: [], seen: null });
    }
    if (!brain.line || brain.stroll || last.down || !this.behind.length) return;
    const what = brain.typed(unit);
    if (this.aside) this.aside.what = what;
    else if (brain.dodge || this.behind.some((one) => brain.hides(one, what.near, what.gap * unit, unit))) {
      this.aside = { what, x: last.x, y: last.y };
      for (const one of this.behind) Object.assign(one, { way: [], seen: null });
    }
  }
  // Goes where it does not hide that line and is not on top of another, or stays if it is fine where it is.
  clear(one, before, brain, area, dt, unit) {
    const { what } = this.aside;
    one.before = { x: before.x, y: before.y };
    one.lead = 0;
    if (brain.hides(one.to || one, what.near, what.gap * unit, unit)) one.to = this.spot(one, brain, area, unit);
    const far = one.to ? Math.hypot(one.to.x - one.x, one.to.y - one.y) : 0;
    if (far < 0.5 * unit) return this.halt(one, before, dt, unit);
    one.way = [one.to];
    this.pace(one, far, clamp(6 * far, 160 * unit, 1500 * unit), dt, unit);
  }
  // The nearest free place above the line, else after, before or below it. None if the screen is too small.
  spot(one, brain, area, unit) {
    const { what } = this.aside,
      { wide, near } = what,
      { aside, above, below } = brain.apart(what, unit),
      room = brain.room(area, unit),
      others = [brain.dodge?.to || brain, ...this.behind.filter((other) => other !== one).map((other) => other.to || other)],
      steps = Array.from({ length: 40 }, (_, i) => i * 0.25 * GAP * unit),
      x = clamp(one.x, room.left, Math.max(room.left, room.right)),
      y = clamp(one.y, room.top, Math.max(room.top, room.bottom)),
      row = (y) => steps.flatMap((step) => [{ x: x - step, y }, { x: x + step, y }]),
      places = {
        above: row(wide.top - above),
        after: steps.map((step) => ({ x: wide.right + aside + step, y })),
        before: steps.map((step) => ({ x: wide.left - aside - step, y })),
        below: row(wide.bottom + below),
      },
      all = what.order
        .flatMap((name) => places[name])
        .filter((to) => to.x >= room.left && to.x <= room.right && to.y >= room.top && to.y <= room.bottom)
        .filter((to) => others.every((other) => Math.hypot(other.x - to.x, other.y - to.y) > 0.9 * GAP * unit)),
      free = (box) => all.find((to) => !brain.hides(to, box, what.gap * unit, unit));
    return free(wide) || free(near) || null;
  }

  // Gets new whims now and then, and melts into them along the way. `gone` is how far it has come since last time.
  fancy(one, gone) {
    if (!this.room) {
      one.whim = STRICT;
      one.left = 0;
      return;
    }
    const between = ([from, to]) => mix(from, to, this.random());
    one.left -= gone;
    if (one.left <= 0) {
      const way = TAU * this.random(),
        far = WHIM.stray * Math.sqrt(this.random());
      one.left = between(WHIM.every);
      one.wish = { dx: far * Math.cos(way), dy: far * Math.sin(way), gap: between(WHIM.gap), leeway: between(WHIM.leeway), gaze: between([-WHIM.gaze, WHIM.gaze]) };
    }
    const k = 1 - Math.exp(-gone / WHIM.ease);
    one.whim = Object.fromEntries(Object.entries(one.whim).map(([name, value]) => [name, mix(value, one.wish[name], k)]));
  }
  // Where it goes to be where the one before it is now, or near that. It does not stray off the screen.
  trace({ whim: { dx, dy } }, { x, y }, unit) {
    const { room } = this;
    if (!room) return { x, y };
    return {
      x: clamp(x + dx * unit, Math.min(room.left, x), Math.max(room.right, x)),
      y: clamp(y + dy * unit, Math.min(room.top, y), Math.max(room.bottom, y)),
    };
  }

  // Once the first one has stopped, one that came to stand on another goes to the nearest free place.
  spread(one, brain, dt, unit) {
    if (this.behind[0].lead > 5 * unit) {
      one.to = null;
      return false;
    }
    const others = [brain, ...this.behind.filter((other) => other !== one).map((other) => other.to || other)],
      free = (to, share) => others.every((other) => Math.hypot(other.x - to.x, other.y - to.y) > share * GAP * unit);
    if (!one.to) {
      if (one.going || free(one, CROWDED)) return false;
      const { room } = this,
        around = [0.4, 0.8, 1.2, 1.6].flatMap((far) =>
          Array.from({ length: 12 }, (_, i) => ({ x: one.x + far * GAP * unit * Math.cos((i * TAU) / 12), y: one.y + far * GAP * unit * Math.sin((i * TAU) / 12) })),
        );
      one.to = around.find((to) => to.x >= room.left && to.x <= room.right && to.y >= room.top && to.y <= room.bottom && free(to, CROWDED + 0.1));
      if (!one.to) return false;
      // It may be content there, though that can be farther from the one before it.
      one.whim = { ...one.whim, leeway: Math.max(one.whim.leeway, 2.5 * GAP) };
    }
    const far = Math.hypot(one.to.x - one.x, one.to.y - one.y);
    if (far < 0.5 * unit) {
      one.to = null;
      return false;
    }
    one.way = [one.to];
    this.pace(one, far, clamp(4 * far, 50 * unit, 120 * unit), dt, unit);
    return true;
  }

  follow(one, before, brain, dt, unit) {
    const { way } = one,
      end = one.seen || one,
      straight = Math.hypot(before.x - one.x, before.y - one.y),
      step = Math.hypot(before.x - end.x, before.y - end.y);
    if (step > 2 * unit) {
      this.fancy(one, one.seen ? step / unit : 0);
      one.seen = { x: before.x, y: before.y };
      way.push(this.trace(one, before, unit));
    }
    let long = 0,
      from = one;
    for (const to of way) {
      long += Math.hypot(to.x - from.x, to.y - from.y);
      from = to;
    }
    if (long > DETOUR.share * straight + DETOUR.more * unit) {
      one.way = [this.trace(one, before, unit)];
      long = Math.hypot(one.way[0].x - one.x, one.way[0].y - one.y);
    }

    // How fast the one before it goes. It takes on that speed, and a little more to catch up.
    const was = one.before || before,
      speed = dt > 0 ? Math.hypot(before.x - was.x, before.y - was.y) / dt : 0;
    one.before = { x: before.x, y: before.y };
    one.lead = mix(one.lead || 0, speed, 1 - Math.exp(-dt * 20));
    const spare = straight - one.whim.gap * GAP * unit,
      // Its way may end somewhat off the one before it.
      left = this.room ? Math.min(spare, long) : spare,
      // While both go on, a moment without any way to go is no reason to stop.
      enough = one.going ? (one.lead > 20 * unit ? -LEEWAY : 0.5) : one.whim.leeway;
    if (this.room && this.spread(one, brain, dt, unit)) return;
    if (left <= enough * unit) return this.halt(one, before, dt, unit);
    // A little behind it only takes quicker steps; far behind it runs. That goes by the speed of the first one:
    // going by the one before it, each would be quicker than the last.
    const most = 1.35 * this.behind[0].lead + 35 * unit + 4 * Math.max(0, left - 45 * unit),
      wish = Math.min(one.lead + 8 * Math.max(0, left), most, FASTEST * unit);
    this.pace(one, left, wish, dt, unit);
  }
  halt(one, before, dt, unit) {
    one.going = false;
    one.speed = 0;
    // At rest it looks out of the picture, a little towards the one before it.
    const rest = 0.5 * clamp((before.x - one.x) / (40 * unit), -1, 1) + one.whim.gaze;
    one.yaw += turnBy(one.yaw, rest) * (1 - Math.exp(-dt * 7));
  }
  // One picture's worth of its way, of which `left` is left.
  pace(one, left, wish, dt, unit) {
    one.going = true;
    one.speed = mix(one.speed, wish, 1 - Math.exp(-dt * 12));
    const go = Math.min(Math.max(0, left), one.speed * dt),
      { x, y } = one;
    this.advance(one, go);
    const [dx, dy] = [one.x - x, one.y - y],
      pace = dt > 0 ? go / dt / unit : 0;
    if (Math.hypot(dx, dy) > 0.01) one.yaw += turnBy(one.yaw, Math.atan2(dx, dy)) * (1 - Math.exp(-dt * 12));
    // The pace goes up and down a little from picture to picture, which shall not show in the steps.
    one.pace = mix(one.pace || 0, pace, 1 - Math.exp(-dt * 10));
    one.move = one.pace > (one.move === "run" ? 0.75 : 1) * RUN_FROM ? "run" : "walk";
    // Beyond this the legs could not be made out any more.
    one.steps += Math.min(go / unit / MOVES[one.move].stride, (one.move === "run" ? 3.4 : 2.6) * dt);
    one.t = one.steps % 1;
  }
  advance(one, go) {
    while (go > 0 && one.way.length) {
      const [to] = one.way,
        far = Math.hypot(to.x - one.x, to.y - one.y);
      if (far > go) {
        one.x += ((to.x - one.x) / far) * go;
        one.y += ((to.y - one.y) / far) * go;
        return;
      }
      one.x = to.x;
      one.y = to.y;
      go -= far;
      one.way.shift();
    }
  }

  // Keeps in mind what the first one does, for those behind to do it later.
  watch({ move, t, roll, stroll }) {
    const last = this.did.at(-1),
      // When the user ends the stroll, a roll still comes to its end.
      joined = IN_TURN.includes(move) && (!!stroll || (!!last?.joined && last.move === move));
    this.did.push({ at: this.now, move, t: move === "roll" ? roll?.at || 0 : t, joined });
    while (this.did.length > 1 && this.did[1].at <= this.now - LATER * MOST_BEHIND) this.did.shift();
  }
  stand(one, i, brain) {
    if (one.going) return;
    one.pace = 0;
    const then = this.did.findLast(({ at }) => at <= this.now - LATER * (i + 1));
    if (then?.joined) {
      one.move = then.move;
      one.t = MOVES[then.move].loop ? then.t - Math.floor(then.t) : clamp(then.t, 0, 1);
      return;
    }
    one.move = TOGETHER.includes(brain.move) ? brain.move : "idle";
    // Not all in step, unless it is something that ends.
    one.t = MOVES[one.move].loop ? (brain.t + 0.29 * (i + 1)) % 1 : clamp(brain.t, 0, 1);
  }

  // Who is lower on the screen is nearer. Of those on about the same height the order stays as it was.
  sort(brain, unit) {
    const all = [brain, ...this.behind],
      order = this.order.filter((n) => n < all.length);
    for (let n = 0; n < all.length; n++) if (!order.includes(n)) order.push(n);
    for (let i = 1; i < order.length; i++)
      for (let k = i; k > 0 && all[order[k]].y > all[order[k - 1]].y + OVERLAP * unit; k--) [order[k - 1], order[k]] = [order[k], order[k - 1]];
    this.order = order;
  }
}
