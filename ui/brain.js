// Decides what the sheep does: where it goes, which move it plays and how its pose looks right now.
// Nothing here touches the screen, so test/brain.test.mjs can run it on its own.
import { TAU, clamp, mix } from "./space.js";
import { MOVES, SLAP_AT, blend } from "./moves.js";

// All distances are in the sheep's units and get multiplied by `unit`, the pixels in one of them.
const BESIDE = 58, // from the pointer to the sheep's feet, sideways
  BELOW = 50, // and downwards
  LEEWAY = 45, // how far the pointer may wander before the sheep follows
  BODY = { wide: 34, tall: 95 },
  RUN_FROM = 190, // units per second
  SIT_AFTER = 7, // seconds without any input
  SLEEP_AFTER = 45,
  FADE = 0.16;

const turnBy = (from, to) => to - from - TAU * Math.round((to - from) / TAU);

// Counts how often a movement turns back within a while.
class Turns {
  constructor(travel, within) {
    Object.assign(this, { travel, within, from: null, way: 0, times: [] });
  }
  clear() {
    this.from = null;
    this.way = 0;
    this.times = [];
  }
  add(x, now) {
    this.from ??= x;
    const way = Math.sign(x - this.from);
    // `from` is the farthest point so far in the present direction.
    if (way === this.way || !way) this.from = x;
    else if (Math.abs(x - this.from) >= this.travel) {
      if (this.way) this.times.push(now);
      this.way = way;
      this.from = x;
    }
    this.times = this.times.filter((t) => now - t < this.within);
    return this.times.length;
  }
}

export class Brain {
  // It starts beside the pointer. x and y are where its feet are, on the screen.
  constructor(input, unit) {
    this.side = 1;
    const { x, y } = this.home(input, input.area, unit);
    Object.assign(this, { x, y, yaw: 0, speed: 0, going: false });
    this.move = "idle";
    this.t = 0;
    this.now = 0;
    this.quiet = 0;
    this.pose = MOVES.idle.pose(0);
    this.old = null;
    this.fade = 1;
    this.look = { x: 0, y: 0 };
    this.roll = { at: 0, to: 0, still: 1 };
    this.slaps = [];
    this.hold = null;
    this.last = null;
    this.shake = new Turns(70, 0.9);
    this.stroke = new Turns(9, 1.6);
    this.events = [];
  }

  // Starts a move. The pose of the moment melts into it.
  play(name) {
    if (name === this.move && MOVES[name].loop) return;
    this.old = this.pose;
    this.fade = 0;
    this.move = name;
    this.t = 0;
    this.landed = false;
    if (["twirl", "dizzy", "call"].includes(name)) this.events.push(name);
  }
  // From outside, such as the tray menu.
  ask(name) {
    this.quiet = 0;
    this.going = false;
    this.play(name);
  }
  get busy() {
    const { loop } = MOVES[this.move];
    return !loop && this.move !== "lieDown";
  }

  home(p, area, unit) {
    const room = { left: area.left + 46 * unit, right: area.right - 46 * unit, top: area.top + 104 * unit, bottom: area.bottom - 8 * unit };
    let side = this.side;
    if (p.x + side * BESIDE * unit > room.right) side = -1;
    else if (p.x + side * BESIDE * unit < room.left) side = 1;
    this.side = side;
    return {
      x: clamp(p.x + side * BESIDE * unit, room.left, Math.max(room.left, room.right)),
      y: clamp(p.y + BELOW * unit, room.top, Math.max(room.top, room.bottom)),
    };
  }

  // input: { x, y, left, right, middle: presses since last time, down: left button held, wheel: notches,
  //          waiting: the system shows its waiting pointer, area: the screen the pointer is on }
  step(dt, input, unit) {
    dt = clamp(dt, 0, 0.1);
    this.now += dt;
    this.events = [];
    const last = this.last || input,
      moved = Math.hypot(input.x - last.x, input.y - last.y) / unit,
      clicks = input.left + input.right + input.middle,
      wheel = input.wheel || 0,
      stirred = moved > 0.5 || clicks || wheel;
    this.last = input;
    this.quiet = stirred || input.down ? 0 : this.quiet + dt;

    const dx = (input.x - this.x) / unit,
      dy = (input.y - this.y) / unit,
      over = Math.abs(dx) < BODY.wide && dy < 4 && dy > -BODY.tall;

    if (["sleep", "lieDown"].includes(this.move) && stirred) this.play(this.move === "sleep" ? "wake" : "idle");
    this.feelings(input, over, unit, moved);
    this.hands(input, dt, unit);
    this.wheel(wheel, dt);
    this.walk(input, over, dt, unit);
    this.rest(input);
    this.advance(dt);
    this.glance(dx, dy, dt);
    return this;
  }

  // Shaking the pointer makes it dizzy, stroking the sheep makes it happy.
  feelings(input, over, unit, moved) {
    const shakes = this.shake.add(input.x / unit, this.now);
    if (over && !input.down) {
      if (this.stroke.add(input.x / unit, this.now) >= 3 && !this.busy) {
        this.stroke.clear();
        this.shake.clear();
        this.ask("twirl");
      }
    } else this.stroke.clear();
    if (moved && shakes >= 5 && this.move !== "dizzy" && this.move !== "wake") {
      this.shake.clear();
      this.hold = null;
      this.ask("dizzy");
    }
  }

  hands(input, dt, unit) {
    if (!input.down) {
      this.hold = null;
      if (this.move === "tug") this.play("idle");
    } else {
      this.hold ??= { x: input.x, y: input.y, for: 0 };
      this.hold.for += dt;
      const far = Math.hypot(input.x - this.hold.x, input.y - this.hold.y) / unit;
      if (this.hold.for > 0.18 && far > 8 && !this.busy && !this.rolling) {
        this.going = false;
        this.play("tug");
      }
    }
    if (input.middle && (!this.busy || this.move.startsWith("slap"))) this.ask("call");
    if (this.going || this.move === "tug" || this.rolling) return;
    for (const [n, name] of [
      [input.left, "slapLeft"],
      [input.right, "slapRight"],
    ])
      if (n && this.slaps.length < 2) this.slaps.push(name);
    const free = !this.busy || (this.move.startsWith("slap") && this.t > 0.6);
    if (this.slaps.length && free) this.play(this.slaps.shift());
    else if (this.busy && !this.move.startsWith("slap")) this.slaps = [];
  }

  get rolling() {
    return this.move === "roll";
  }
  wheel(notches, dt) {
    const { roll } = this;
    roll.still += dt;
    if (notches && !this.busy && this.move !== "tug") {
      if (!this.rolling) {
        roll.at = roll.to = 0;
        this.going = false;
        this.play("roll");
      }
      roll.still = 0;
      roll.to = clamp(roll.to + notches * 0.34, roll.at - 1.5, roll.at + 1.5);
    }
    if (!this.rolling) return;
    // Afterwards it finishes the roll it is in.
    if (roll.still > 0.15) roll.to = roll.to > roll.at ? Math.ceil(roll.to - 0.02) : Math.floor(roll.to + 0.02);
    const rest = roll.to - roll.at,
      step = clamp(rest * 7, -1.7, 1.7);
    roll.at += Math.abs(rest) < 0.004 ? rest : clamp(step + 0.25 * Math.sign(rest), -1.8, 1.8) * Math.min(dt, Math.abs(rest) / 0.3);
    if (roll.still > 0.15 && Math.abs(roll.to - roll.at) < 0.012) this.play("idle");
  }

  walk(input, over, dt, unit) {
    if (this.move === "tug") {
      // Towed along, a little below and beside the pointer.
      const k = 1 - Math.exp(-dt * 16);
      this.x = mix(this.x, input.x + this.side * 20 * unit, k);
      this.y = mix(this.y, input.y + 40 * unit, k);
      this.yaw += turnBy(this.yaw, -0.45 * this.side) * k;
      return;
    }
    const place = () => this.home(input, input.area, unit);
    let home = place(),
      ex = home.x - this.x,
      ey = home.y - this.y;
    const free = !this.busy && !this.rolling;
    if (!this.going && free && !over && (Math.abs(ex) > LEEWAY * unit || Math.abs(ey) > LEEWAY * unit)) {
      this.going = true;
      this.slaps = [];
    }
    if (this.going && free) {
      // It stays on the side from which it comes.
      if (Math.abs(input.x - this.x) > 20 * unit) this.side = this.x > input.x ? 1 : -1;
      home = place();
      ex = home.x - this.x;
      ey = home.y - this.y;
      const far = Math.hypot(ex, ey),
        wish = clamp(far * 3.4, 50 * unit, 1500 * unit);
      this.speed = mix(this.speed, wish, 1 - Math.exp(-dt * 14));
      const go = Math.min(far, this.speed * dt),
        pace = this.speed / unit;
      if (far > 0) {
        this.x += (ex / far) * go;
        this.y += (ey / far) * go;
      }
      if (far <= 3 * unit) {
        this.going = false;
        this.speed = 0;
        this.play("idle");
      } else {
        const gait = pace > (this.move === "run" ? 0.75 : 1) * RUN_FROM ? "run" : "walk";
        // The feet carry on where they are when it changes its pace.
        const { t } = this;
        if (gait !== this.move) {
          this.play(gait);
          this.t = t % 1;
        }
        // Beyond this the legs could not be made out any more.
        this.t += Math.min(go / unit / MOVES[gait].stride, (gait === "run" ? 3.4 : 2.6) * dt);
        this.yaw += turnBy(this.yaw, Math.atan2(ex, ey * 0.8 + 0.15 * far)) * (1 - Math.exp(-dt * 11));
      }
      return;
    }
    this.speed = 0;
    this.yaw += turnBy(this.yaw, this.busy || this.rolling ? 0 : -0.24 * this.side) * (1 - Math.exp(-dt * 8));
  }

  // What to do when there is nothing to do.
  rest(input) {
    if (this.going || this.busy || this.rolling || this.move === "tug") return;
    if (input.waiting) return this.play("loading");
    if (["sleep", "lieDown"].includes(this.move)) return;
    this.play(this.quiet > SLEEP_AFTER ? "lieDown" : this.quiet > SIT_AFTER ? "sit" : "idle");
  }

  advance(dt) {
    const move = MOVES[this.move];
    if (move.seconds) this.t += dt / move.seconds;
    if (this.move.startsWith("slap") && !this.landed && this.t >= SLAP_AT) {
      this.landed = true;
      this.events.push("slap");
    }
    if (this.move === "sleep" && Math.floor(this.t) !== Math.floor(this.t - dt / move.seconds)) this.events.push("snore");
    if (!move.loop && this.t >= 1) this.play(move.next || "idle");

    const { pose } = MOVES[this.move],
      t = this.rolling ? this.roll.at : MOVES[this.move].loop ? this.t % 1 : this.t;
    let q = pose(t);
    this.fade = Math.min(1, this.fade + dt / FADE);
    if (this.old && this.fade < 1) q = blend(this.old, q, this.fade * this.fade * (3 - 2 * this.fade));
    else this.old = null;
    this.pose = q;
  }

  // The eyes follow the pointer.
  glance(dx, dy, dt) {
    const far = Math.max(30, Math.hypot(dx, dy + 55)),
      k = 1 - Math.exp(-dt * 10);
    this.look.x = mix(this.look.x, dx / far, k);
    this.look.y = mix(this.look.y, -(dy + 55) / far, k);
  }
  // The pose with everything that comes on top of the move.
  picture() {
    const q = { ...this.pose, root: { ...this.pose.root }, eyes: { ...this.pose.eyes } };
    q.root.yaw += this.yaw;
    if (["idle", "sit", "loading"].includes(this.move)) {
      q.eyes.lookX = this.look.x;
      q.eyes.lookY = this.look.y;
    }
    return q;
  }
}
