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
  }
  get going() {
    return this.behind.some((one) => one.going);
  }

  // `brain` is the first sheep, and `area` the screen that it is on.
  step(brain, count, area, dt, unit) {
    dt = clamp(dt, 0, 0.1);
    this.now += dt;
    this.watch(brain);
    while (this.behind.length > count) this.behind.pop();
    while (this.behind.length < count) this.behind.push(this.join(brain, area, unit));
    this.behind.forEach((one, i) => this.follow(one, this.behind[i - 1] || brain, dt, unit));
    this.behind.forEach((one, i) => this.stand(one, i, brain));
    this.sort(brain, unit);
  }

  // A new one comes to the end of the line, on the side away from the pointer if there is room.
  join(brain, area, unit) {
    const last = this.behind.at(-1) || brain,
      edge = 46 * unit,
      fits = (x) => x >= area.left + edge && x <= area.right - edge,
      x = [brain.side, -brain.side].map((side) => last.x + side * GAP * unit).find(fits) ?? last.x;
    return { x, y: last.y, yaw: 0, speed: 0, going: false, move: "idle", t: 0, steps: 0, way: [] };
  }

  follow(one, before, dt, unit) {
    const { way } = one,
      end = way.at(-1) || one,
      straight = Math.hypot(before.x - one.x, before.y - one.y);
    if (Math.hypot(before.x - end.x, before.y - end.y) > 2 * unit) way.push({ x: before.x, y: before.y });
    let long = 0,
      from = one;
    for (const to of way) {
      long += Math.hypot(to.x - from.x, to.y - from.y);
      from = to;
    }
    if (long > DETOUR.share * straight + DETOUR.more * unit) one.way = [{ x: before.x, y: before.y }];

    // How fast the one before it goes. It takes on that speed, and a little more to catch up.
    const was = one.before || before,
      speed = dt > 0 ? Math.hypot(before.x - was.x, before.y - was.y) / dt : 0;
    one.before = { x: before.x, y: before.y };
    one.lead = mix(one.lead || 0, speed, 1 - Math.exp(-dt * 20));
    const left = straight - GAP * unit,
      // While both go on, a moment without any way to go is no reason to stop.
      enough = one.going ? (one.lead > 20 * unit ? -LEEWAY : 0.5) : LEEWAY;
    if (left <= enough * unit) {
      one.going = false;
      one.speed = 0;
      // At rest it looks out of the picture, a little towards the one before it.
      const rest = 0.5 * clamp((before.x - one.x) / (40 * unit), -1, 1);
      one.yaw += turnBy(one.yaw, rest) * (1 - Math.exp(-dt * 7));
      return;
    }
    one.going = true;
    // A little behind it only takes quicker steps; far behind it runs. That goes by the speed of the first one:
    // going by the one before it, each would be quicker than the last.
    const most = 1.35 * this.behind[0].lead + 35 * unit + 4 * Math.max(0, left - 45 * unit),
      wish = Math.min(one.lead + 8 * Math.max(0, left), most, FASTEST * unit);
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
