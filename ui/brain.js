// Decides what the sheep does: where it goes, which move it plays and how its pose looks right now.
// Nothing here touches the screen, so test/brain.test.mjs can run it on its own.
import { ON_STROLL } from "./actions.js";
import { TAU, VIEW_Y, VIEW_Z, clamp, mix, smooth } from "./space.js";
import { MOVES, SLAP_AT, blend, clone } from "./moves.js";

// All distances are in the sheep's units and get multiplied by `unit`, the pixels in one of them.
const BESIDE = 58, // from the pointer to the sheep's feet, sideways
  BELOW = 50, // and downwards
  LEEWAY = 45, // how far the pointer may wander before the sheep follows
  BODY = { wide: 34, tall: 95 },
  TALL = 104, // with some room over its head
  EARS = 42, // how far aside it still hides the pointer
  RUN_FROM = 190, // units per second
  SIT_AFTER = 7, // seconds without any input
  SLEEP_AFTER = 45,
  STROLL_AFTER = 30,
  UNCOVER_AFTER = 0.4, // seconds the pointer rests on the sheep until that steps off its tip
  FADE = 0.16,
  // To slap the tip of the pointer the feet have to be this far beside and below it.
  STRIKE = { near: 34, far: 46, above: 8, below: 58 },
  // Below a pointer that is over its head it stands with its back to the viewer: from `enter` upwards,
  // until it comes down to `leave`. `wide` is how far aside that may be, as a share of the height.
  UNDER = { enter: 85, leave: 70, wide: 0.8, below: 98, aside: 22 },
  STRIKE_UP = { near: 14, far: 34, low: 78, high: 104 },
  TYPING = { keys: 3, within: 1, last: 1.4 }, // so many presses in so many seconds are typing, until a pause this long
  NEAR = 130, // without following it only takes hold of a pointer this close
  LUNGE = 170, // how far it jumps for that; from farther away it runs first
  DRAG = 8, // how far the pointer goes with the button held until that is a drag
  // Where the feet are from the pointer while dragging: sideways, and up or down with the hands on the very tip.
  TOW = { beside: 20, below: 40 },
  TOW_UPRIGHT = { beside: 29, below: 27 },
  // While text is selected: how far it keeps from the lines, and a little more for where it goes.
  CLEAR = { gap: 30, spare: 12 },
  // The same for the line that is being typed, and how much of that counts: before the first place of the caret
  // that is known, after the caret, and after it when looking for a place to stay for longer.
  LINE = { gap: 14, before: 60, after: 40, ahead: 240 },
  // What it has to tell stays for `least` seconds and until the pointer passes over the sheep, or until the user
  // has been there for `seen` seconds. It rings so many times, so many seconds apart.
  NOTICE = { least: 3, seen: 30, present: 5, rings: 3, every: 10 },
  HAND = 4, // from the sole of a hand to its middle
  // How much of its attention the pointer gets during a move.
  GAZE = { idle: 1, sit: 1, loading: 0.5, walk: 1, run: 1, slapLeft: 1, slapRight: 1, tug: 1 };

// What it does on a stroll and how likely each is. Those in ON_STROLL of ui/actions.js have switches of their own.
const PASTIMES = { walk: 6, run: 2.5, sit: 1.5, roll: 1.5, twirl: 1, call: 1, type: 0.7, dizzy: 0.4, sleep: 0.5 };

// 0 for a movement to the side, 1 for one up or down.
const steep = (x, y) => smooth(Math.abs(y) / (Math.hypot(x, y) || 1), 0.6, 0.9);
// Whether the way from a to b touches the body of a sheep whose feet are at 0, 0. A quick pointer may
// be on one side of it in one picture and on the other side in the next.
function crosses(a, b) {
  let from = 0,
    to = 1;
  for (const [p, q, low, high] of [
    [a.x, b.x, -BODY.wide, BODY.wide],
    [a.y, b.y, -BODY.tall, 4],
  ]) {
    if (p === q) {
      if (p <= low || p >= high) return false;
      continue;
    }
    const [s, t] = [(low - p) / (q - p), (high - p) / (q - p)];
    from = Math.max(from, Math.min(s, t));
    to = Math.min(to, Math.max(s, t));
  }
  return from < to;
}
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
    this.notices = []; // what it has to tell the user, the first of them now
    this.above = 0; // how much room the bubble for that takes over its head
    this.side = 1;
    const { x, y } = this.home(input, input.area, unit);
    Object.assign(this, { x, y, yaw: 0, heading: 0, speed: 0, going: false, aside: false });
    this.move = "idle";
    this.t = 0;
    this.now = 0;
    this.quiet = 0;
    this.pose = MOVES.idle.pose(0);
    this.old = null;
    this.fade = 1;
    this.look = { yaw: 0, pitch: 0, x: 0, y: 0 };
    this.hit = { x: 0, y: 0, up: 0 };
    this.under = false;
    this.roll = { at: 0, to: 0, still: 1 };
    this.slaps = [];
    this.hold = null;
    this.grip = null; // while dragging: from the pointer to its feet, in pixels
    this.haul = null; // and how it walks along: speed, time in the cycle of steps, which way, how much,
    // and `upright`: how far the drag goes up or down and not sideways
    this.shy = null; // while text is selected: `to`: where it goes to be out of the way
    this.wrote = -Infinity; // when a key for text was pressed last
    this.line = null; // the line that is being typed: its `top` and `bottom`, from where and up to where (`x`)
    this.dodge = null; // while it is out of the way of that: `to`: where it goes, `x`, `y`: where the pointer was
    this.last = null;
    this.shake = new Turns(70, 0.9);
    this.stroke = new Turns(9, 1.6);
    this.events = [];
    this.off = []; // names from ui/actions.js that it shall not do
    this.lost = false; // shaken dizzy it lost the pointer, and stays where it is until that passes over it
    this.idle = 0; // like `quiet`, but keys count too
    this.stroll = null; // while strolling: `to`: where it goes, `pace`: how fast, `left`: seconds until the next pastime,
    // `gaze`: the direction it looks in meanwhile, `did`: the pastime before
    this.random = Math.random;
    this.presses = [];
    this.typing = false;
    this.taps = 0; // presses that the hands have yet to make
  }
  may(name) {
    return !this.off.includes(name);
  }
  get follows() {
    return this.may("follow") && !this.lost;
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
    this.quiet = this.idle = 0;
    this.stroll = null;
    this.going = false;
    this.play(name);
  }
  // Something to tell the user. `what` is for whoever draws it. What comes from the same `id` takes the place
  // of what is still waiting to be seen.
  tell(what, { id = null, sound = true } = {}) {
    const notice = { what, id, sound, age: 0, seen: 0, rings: 0 },
      at = id === null ? -1 : this.notices.findIndex((other) => other.id === id);
    if (at < 0) this.notices.push(notice);
    else this.notices[at] = notice;
  }
  get notice() {
    return this.notices[0];
  }
  get slapping() {
    return this.move.startsWith("slap");
  }
  get busy() {
    const { loop } = MOVES[this.move];
    return !loop && this.move !== "lieDown";
  }

  // Where its feet may be, so that all of it is on the screen.
  room(area, unit) {
    const above = TALL + (this.notice ? this.above : 0);
    return { left: area.left + 46 * unit, right: area.right - 46 * unit, top: area.top + above * unit, bottom: area.bottom - 8 * unit };
  }
  home(p, area, unit, beside = BESIDE) {
    const room = this.room(area, unit);
    let side = this.side;
    if (p.x + side * BESIDE * unit > room.right) side = -1;
    else if (p.x + side * BESIDE * unit < room.left) side = 1;
    this.side = side;
    return {
      x: clamp(p.x + side * beside * unit, room.left, Math.max(room.left, room.right)),
      y: clamp(p.y + BELOW * unit, room.top, Math.max(room.top, room.bottom)),
    };
  }

  // How far beside the pointer it is, after settling on which side: the one where it is already.
  beside(input, unit) {
    if (Math.abs(input.x - this.x) > 20 * unit) this.side = this.x > input.x ? 1 : -1;
    this.home(input, input.area, unit);
    return ((this.x - input.x) * this.side) / unit;
  }
  // The nearest place from where a hand gets to the tip of the pointer. At the edge of the screen
  // that may be a little outside.
  strike(input, unit, name = this.move) {
    let beside = this.beside(input, unit);
    const below = (this.y - input.y) / unit;
    if (this.under) {
      // The hand goes up past the head on its own side, unless the edge of the screen is there.
      if (Math.abs(beside) <= 20) {
        this.side = name === "slapLeft" ? 1 : -1;
        this.home(input, input.area, unit);
        beside = ((this.x - input.x) * this.side) / unit;
      }
      return {
        x: input.x + this.side * clamp(beside, STRIKE_UP.near, STRIKE_UP.far) * unit,
        y: input.y + clamp(below, STRIKE_UP.low, STRIKE_UP.high) * unit,
      };
    }
    return {
      x: input.x + this.side * clamp(beside, STRIKE.near, STRIKE.far) * unit,
      y: input.y + clamp(below, -STRIKE.above, STRIKE.below) * unit,
    };
  }

  // input: { x, y, left, right, middle: presses since last time, down: left button held,
  //          text: that went down on text, wheel: notches,
  //          keys: presses of keys for text since last time, caret: { x, top, bottom } where they write to, if known,
  //          away: seconds since the user last did anything at all, fullscreen: some program has the whole screen,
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
    this.went = { x: (input.x - last.x) / unit, y: (input.y - last.y) / unit };
    this.quiet = stirred || input.down ? 0 : this.quiet + dt;
    this.idle = this.quiet && !input.keys && !this.notice ? this.idle + dt : 0;
    this.keys(input.keys || 0);
    this.leave(input);

    const dx = (input.x - this.x) / unit,
      dy = (input.y - this.y) / unit,
      over = Math.abs(dx) < BODY.wide && dy < 4 && dy > -BODY.tall,
      passed = moved && crosses({ x: dx - this.went.x, y: dy - this.went.y }, { x: dx, y: dy });

    // The shaking itself does not count, only what comes after the dizziness.
    if (this.lost && passed && this.move !== "dizzy") this.lost = false;
    if (this.notice) this.announce(input, passed, dt);

    if (["sleep", "lieDown"].includes(this.move) && (stirred || input.keys || !this.may("sleep"))) this.play(this.move === "sleep" ? "wake" : "idle");
    // A slap ends the way it began.
    if (!this.slapping || this.t > 0.6) {
      const { enter, leave, wide } = UNDER;
      // A pointer that it does not follow may be far above; it need not turn its back for that.
      this.under = !this.stroll && (this.follows || -dy < 170) && -dy > (this.under ? leave : enter) && Math.abs(dx) < wide * -dy + (this.under ? 15 : 0);
    }
    this.feelings(input, over, unit, moved);
    this.write(input, unit);
    this.hands(input, unit);
    this.wheel(wheel, dt);
    if (this.stroll) this.wander(input, dt, unit);
    else if (this.shy) this.clear(this.shy, this.selection(input), input, dt, unit);
    else if (this.dodge) this.clear(this.dodge, this.line && this.typed(unit), input, dt, unit);
    else {
      this.walk(input, over, dt, unit);
      this.rest(input);
    }
    this.advance(dt);
    this.glance(input, dt, unit);
    return this;
  }

  announce(input, passed, dt) {
    const { notice } = this;
    if (notice.rings < NOTICE.rings && notice.age >= notice.rings * NOTICE.every) {
      notice.rings++;
      if (notice.sound) this.events.push("timer");
      // With its hands full it only shows the bubble.
      if (!input.down && !this.slapping) {
        this.going = false;
        this.play("tell");
      }
    }
    notice.age += dt;
    // While the user is away it waits for them.
    if ((input.away ?? this.quiet) < NOTICE.present) notice.seen += dt;
    if (notice.seen > NOTICE.seen || (passed && !input.down && notice.age > NOTICE.least)) this.notices.shift();
  }

  keys(count) {
    for (let i = 0; i < count; i++) this.presses.push(this.now);
    this.presses = this.presses.filter((at) => this.now - at < TYPING.last);
    const { length } = this.presses.filter((at) => this.now - at < TYPING.within);
    this.typing = this.may("type") && (this.typing ? this.presses.length > 0 : length >= TYPING.keys);
    // Faster than the hands can go, some presses are left out.
    this.taps = this.typing ? Math.min(this.taps + count, 3) : 0;
  }

  // Follows the line that is being typed, and notices when the sheep hides it.
  write(input, unit) {
    const { caret } = input;
    if (input.keys) this.wrote = this.now;
    if (!this.may("dodge") || this.now - this.wrote > TYPING.last) this.line = null;
    else if (caret) {
      const { x, top, bottom } = caret,
        same = this.line && Math.abs(top - this.line.top) < (bottom - top) / 2;
      this.line = { x, top, bottom, from: Math.min(x - LINE.before * unit, same ? this.line.from : Infinity) };
    }
    if (this.dodge) {
      // It stays there in a pause too, until the pointer is used again.
      if (!this.used(this.dodge, input, unit) && !this.lost && !this.stroll && this.may("dodge")) return;
      this.dodge = null;
      if (this.stroll) return;
      this.going = false;
      if (["walk", "run"].includes(this.move)) this.play("idle");
    } else if (this.line && !this.lost && !this.stroll && !this.going && !this.busy && !this.rolling && !input.down && !this.slaps.length) {
      const { near, gap } = this.typed(unit);
      if (this.hides(this, near, gap * unit, unit)) this.dodge = { to: null, x: input.x, y: input.y };
    }
  }

  // Whether the user has turned to the pointer again, which was at x, y.
  used({ x, y }, input, unit) {
    return !!(input.down || input.left || input.right) || Math.hypot(input.x - x, input.y - y) > LEEWAY * unit;
  }

  // Shaking the pointer makes it dizzy, stroking the sheep makes it happy.
  feelings(input, over, unit, moved) {
    // While something is dragged it only holds on.
    if (input.down) {
      this.shake.clear();
      this.stroke.clear();
      return;
    }
    const shakes = this.shake.add(input.x / unit, this.now);
    if (over && this.may("twirl")) {
      if (this.stroke.add(input.x / unit, this.now) >= 3 && !this.busy) {
        this.stroke.clear();
        this.shake.clear();
        this.ask("twirl");
      }
    } else this.stroke.clear();
    if (moved && this.may("dizzy") && shakes >= 5 && this.move !== "dizzy" && this.move !== "wake") {
      this.shake.clear();
      this.ask("dizzy");
      this.lost = true;
    }
  }

  hands(input, unit) {
    if (!input.down) {
      this.hold = null;
      if (this.grip) {
        // It lets go where the pointer is now; the window has been taken there already.
        this.x = input.x + this.grip.x;
        this.y = input.y + this.grip.y;
        this.grip = this.haul = null;
      }
      if (this.shy) {
        this.shy = null;
        this.going = false;
        if (["walk", "run"].includes(this.move)) this.play("idle");
      }
      if (this.move === "tug") this.play("idle");
    } else {
      this.hold ??= { x: input.x, y: input.y, text: input.text && this.may("select") };
      const far = Math.hypot(input.x - this.hold.x, input.y - this.hold.y) / unit;
      const reach = this.follows || Math.hypot(this.hold.x - this.x, this.hold.y - this.y + 40 * unit) < NEAR * unit;
      // Whatever it is doing, a drag comes first.
      if (this.hold.text) {
        if (far > DRAG && !this.lost && !this.shy) {
          this.shy = { to: null };
          this.slaps = [];
          this.going = false;
          if (this.slapping || ["walk", "run"].includes(this.move)) this.play("idle");
        }
      } else if (this.may("tug") && reach && this.move !== "tug" && (this.grip || far > DRAG)) {
        this.going = false;
        this.grip ??= { x: this.x - input.x, y: this.y - input.y };
        this.haul ??= { x: 0, y: 0, t: 0, way: 1, much: 0, upright: steep(input.x - this.hold.x, input.y - this.hold.y) };
        this.slaps = [];
        this.lost = false;
        this.play("tug");
      }
    }
    const middle = input.middle && this.may("call");
    if (middle && this.move === "tug") this.events.push("call");
    else if (middle && (!this.busy || this.slapping)) this.ask("call");
    if (this.move === "tug" || this.rolling || this.shy) return;
    for (const [n, name] of [
      [input.left, "slapLeft"],
      [input.right, "slapRight"],
    ])
      // On the way it only remembers one. A slap may take a jump, so there is none while it shall stay.
      if (n && this.may(name) && !this.lost && this.slaps.length < (this.going ? 1 : 2)) this.slaps.push(name);
    if (this.busy && !this.slapping) this.slaps = [];
    if (!this.slaps.length || (this.busy && !(this.slapping && this.t > 0.6))) return;
    const { side } = this,
      spot = this.strike(input, unit, this.slaps[0]);
    if (Math.hypot(spot.x - this.x, spot.y - this.y) < LUNGE * unit) {
      this.going = false;
      this.play(this.slaps.shift());
    } else {
      this.side = side;
      // It will not get any nearer.
      if (!this.follows) this.slaps = [];
    }
  }

  get rolling() {
    return this.move === "roll";
  }
  wheel(notches, dt) {
    const { roll } = this;
    roll.still += dt;
    if (notches && this.may("roll") && !this.busy && this.move !== "tug" && !this.shy?.to && !this.dodge?.to) {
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
      // Moves exactly as the pointer does. Only its place beside the pointer is reached little by little.
      const k = 1 - Math.exp(-dt * 16),
        { grip } = this,
        { upright } = this.haul;
      grip.x = mix(grip.x, this.side * mix(TOW.beside, TOW_UPRIGHT.beside, upright) * unit, k);
      grip.y = mix(grip.y, mix(TOW.below, TOW_UPRIGHT.below, upright) * unit, k);
      this.x = input.x + grip.x;
      this.y = input.y + grip.y;
      this.tip = { x: -grip.x / unit, y: -grip.y / unit };
      this.trudge(dt);
      return;
    }
    if (this.slapping) {
      this.lunge(input, dt, unit);
      return;
    }
    // It does not back away from a pointer that comes nearer, but turns with it and follows when it has passed.
    const free = !this.busy && !this.rolling,
      room = this.room(input.area, unit);
    // But it would hide what a pointer resting on it points at, so then it steps off, to the nearer side.
    if (!this.going || !this.quiet) this.aside = false;
    const hidden = over || (Math.abs(input.x - this.x) < EARS * unit && input.y < this.y && input.y > this.y - BODY.tall * unit);
    if (this.going && !this.aside && !this.follows) {
      this.going = false;
      this.play("idle");
    }
    if (hidden && this.may("aside") && !this.lost && free && !this.going && this.quiet > UNCOVER_AFTER) {
      this.going = this.aside = true;
      this.side = this.x < input.x ? -1 : 1;
    }
    const beside = clamp(this.beside(input, unit), STRIKE.near, BESIDE),
      // From under a pointer at its head it only has to go down a little, if the screen does not end there.
      sideways = this.aside && !(this.under && input.y + UNDER.below * unit <= room.bottom),
      full = this.home(input, input.area, unit, sideways ? BESIDE : beside),
      // Sideways it only goes up or down as far as it would have to follow right afterwards.
      slack = (LEEWAY - 5) * unit,
      home = sideways
        ? { x: full.x, y: clamp(clamp(this.y, full.y - slack, full.y + slack), room.top, room.bottom) }
        : this.under
        ? {
            x: clamp(clamp(this.x, input.x - UNDER.aside * unit, input.x + UNDER.aside * unit), room.left, room.right),
            y: clamp(input.y + UNDER.below * unit, room.top, room.bottom),
          }
        : full,
      ex = home.x - this.x,
      ey = home.y - this.y;
    // A slap at the edge can take it there.
    const outside = this.x < room.left - 1 || this.x > room.right + 1 || this.y < room.top - 1 || this.y > room.bottom + 1;
    if (!this.going && free && this.follows && (outside || (!over && (Math.abs(ex) > LEEWAY * unit || Math.abs(ey) > LEEWAY * unit)))) this.going = true;
    if (this.going && free) {
      const far = Math.hypot(ex, ey),
        wish = clamp(far * 3.4, 50 * unit, 1500 * unit);
      if (this.stride(ex, ey, wish, this.toward(input, unit).yaw, dt, unit)) {
        this.going = false;
        this.play("idle");
      }
      return;
    }
    this.speed = 0;
    const rest = GAZE[this.move] ? (this.under ? 1 : 0.45) * this.toward(input, unit).yaw : -0.24 * this.side;
    this.yaw += turnBy(this.yaw, this.busy || this.rolling ? 0 : rest) * (1 - Math.exp(-dt * 8));
  }

  // Whether it would cover some of a box, or come closer to that than `gap`, with its feet at a place.
  hides({ x, y }, { left, top, right, bottom }, gap, unit) {
    const [wide, tall] = [EARS * unit, TALL * unit];
    return x + wide > left - gap && x - wide < right + gap && y > top - gap && y - tall < bottom + gap;
  }
  // What to keep clear of: `near` is what it must not hide, `wide` is what it better leaves free when it goes,
  // and `order` is where it goes to, the best first.
  selection({ x, y }) {
    const { hold } = this,
      box = { left: Math.min(hold.x, x), right: Math.max(hold.x, x), top: Math.min(hold.y, y), bottom: Math.max(hold.y, y) },
      // Best where the selection comes from, so that it need not move again.
      sides = x < hold.x ? ["after", "before"] : ["before", "after"];
    return { near: box, wide: box, gap: CLEAR.gap, order: y < hold.y ? ["below", ...sides, "above"] : ["above", ...sides, "below"] };
  }
  typed(unit) {
    const { x, from, top, bottom } = this.line,
      upTo = (more) => ({ left: from, right: x + more * unit, top, bottom });
    // The next lines come below, and so does the list of an input method.
    return { near: upTo(LINE.after), wide: upTo(LINE.ahead), gap: LINE.gap, order: ["above", "after", "before", "below"] };
  }
  // How far from that the feet are to be for going there: sideways, above and below.
  apart({ gap }, unit) {
    const far = (gap + CLEAR.spare) * unit;
    return { aside: far + EARS * unit, above: far, below: far + TALL * unit };
  }
  // Goes out of the way of that if need be, and otherwise waits where it is. `state.to` is where it goes.
  clear(state, what, input, dt, unit) {
    if (what && this.hides(state.to || this, what.near, what.gap * unit, unit)) {
      const { near, wide, order } = what,
        room = this.room(input.area, unit),
        gap = what.gap * unit,
        { aside, above, below } = this.apart(what, unit),
        inside = (spot) => ({
          x: clamp(spot.x, room.left, Math.max(room.left, room.right)),
          y: clamp(spot.y, room.top, Math.max(room.top, room.bottom)),
        }),
        x = clamp(this.x, wide.left - BESIDE * unit, wide.right + BESIDE * unit),
        places = {
          above: { x, y: wide.top - above },
          below: { x, y: wide.bottom + below },
          before: { x: wide.left - aside, y: this.y },
          after: { x: wide.right + aside, y: this.y },
        },
        spots = order.map((name) => inside(places[name])),
        free = (box) => spots.find((spot) => !this.hides(spot, box, gap, unit));
      // If there is no room anywhere, at least not at the pointer.
      state.to = free(wide) || free(near) || { x: 2 * input.x < room.left + room.right ? room.right : room.left, y: inside(this).y };
      if (this.busy || this.rolling) this.play("idle");
    }
    if (state.to) {
      const ex = state.to.x - this.x,
        ey = state.to.y - this.y,
        wish = clamp(Math.hypot(ex, ey) * 6, 160 * unit, 1500 * unit);
      this.going = !this.stride(ex, ey, wish, this.toward(input, unit).yaw, dt, unit);
      if (this.going) return;
      state.to = null;
      this.play("idle");
    }
    this.speed = 0;
    const rest = this.busy || this.rolling ? 0 : (this.under ? 1 : 0.45) * this.toward(input, unit).yaw;
    this.yaw += turnBy(this.yaw, rest) * (1 - Math.exp(-dt * 8));
    this.rest(input);
  }

  // One picture's worth of the way to a place that is ex, ey from here. Close to it, it turns to `near`.
  // Tells whether it has arrived.
  stride(ex, ey, wish, near, dt, unit) {
    const far = Math.hypot(ex, ey);
    this.speed = mix(this.speed, wish, 1 - Math.exp(-dt * 14));
    const go = Math.min(far, this.speed * dt),
      pace = this.speed / unit;
    if (far > 0) {
      this.x += (ex / far) * go;
      this.y += (ey / far) * go;
    }
    if (far <= 3 * unit) {
      this.speed = 0;
      return true;
    }
    const gait = pace > (this.move === "run" ? 0.75 : 1) * RUN_FROM ? "run" : "walk";
    // The feet carry on where they are when it changes its pace.
    const { t } = this;
    if (gait !== this.move) {
      this.play(gait);
      this.t = t % 1;
    }
    // On a long way it faces where it goes, even with its back to the viewer.
    const k = smooth(far / unit, 25, 90);
    this.heading = Math.atan2(mix(Math.sin(near), ex / far, k), mix(Math.cos(near), ey / far, k));
    // Close by it may have to step backwards.
    const back = Math.cos(turnBy(this.yaw, Math.atan2(ex, ey))) < -0.3;
    // Beyond this the legs could not be made out any more.
    this.t += (back ? -1 : 1) * Math.min(go / unit / MOVES[gait].stride, (gait === "run" ? 3.4 : 2.6) * dt);
    this.yaw += turnBy(this.yaw, this.heading) * (1 - Math.exp(-dt * 11));
    return false;
  }

  // Sets out for a stroll when the user has not done anything for a while, and ends it as soon as they do.
  leave(input) {
    const still = Math.min(this.idle, input.away ?? Infinity),
      wanted = this.may("stroll") && !this.lost && still > STROLL_AFTER && !input.fullscreen && !(input.waiting && this.may("loading"));
    if (wanted && !this.stroll && !this.going && !this.busy && !this.rolling) this.stroll = { to: null, pace: 0, left: 0, gaze: 0, did: null };
    if (wanted || !this.stroll) return;
    this.stroll = null;
    this.going = false;
    // A roll comes to its end, and from sleep it wakes up in its own way.
    if (!["roll", "sleep", "lieDown", "wake"].includes(this.move)) this.play("idle");
  }
  wander(input, dt, unit) {
    const { stroll } = this,
      turn = (yaw) => (this.yaw += turnBy(this.yaw, yaw) * (1 - Math.exp(-dt * 5)));
    if (this.busy || this.rolling) return turn(0);
    if (stroll.to) {
      const ex = stroll.to.x - this.x,
        ey = stroll.to.y - this.y,
        wish = clamp(Math.hypot(ex, ey) * 3.4, 50 * unit, stroll.pace * unit);
      this.going = !this.stride(ex, ey, wish, stroll.gaze, dt, unit);
      if (this.going) return;
      stroll.to = null;
      this.play("idle");
    }
    if (this.move === "type") this.taps = 1;
    stroll.left -= dt;
    if (stroll.left > 0) return turn(0.5 * stroll.gaze);
    // Between two pastimes it stands and looks about.
    if (this.move !== "idle") {
      this.play(this.move === "sleep" ? "wake" : "idle");
      stroll.left = 1;
    } else this.amuse(input, unit);
  }
  // Picks the next pastime.
  amuse(input, unit) {
    const { stroll } = this,
      between = (from, to) => mix(from, to, this.random()),
      // It sets out on foot, and does nothing but walking and running twice in a row.
      able = Object.entries(PASTIMES).filter(
        ([name]) => ["walk", "run"].includes(name) || (stroll.did && name !== stroll.did && this.may(name in ON_STROLL ? `stroll:${name}` : name)),
      );
    let at = this.random() * able.reduce((sum, [, weight]) => sum + weight, 0);
    const [name] = able.find(([, weight]) => (at -= weight) < 0) || able[0];
    stroll.did = name;
    stroll.gaze = between(-1.1, 1.1);
    stroll.left = between(0.8, 3); // counts once it has arrived or finished
    if (name === "walk" || name === "run") {
      stroll.pace = name === "run" ? between(260, 420) : between(70, 120);
      stroll.to = this.somewhere(input, unit, ...(name === "run" ? [450, 1600] : [120, 600]));
      this.going = true;
    } else if (name === "roll") {
      Object.assign(this.roll, { at: 0, to: this.random() < 0.5 ? 1 : 2, still: 0 });
      this.play("roll");
    } else {
      if (name === "sit") stroll.left = between(5, 10);
      if (name === "type") stroll.left = between(3, 6);
      if (name === "sleep") stroll.left = between(20, 40);
      this.play(name === "sleep" ? "lieDown" : name);
    }
  }
  // A place on the screen that is so far away, and where it does not hide the pointer.
  somewhere(input, unit, least, most) {
    const room = this.room(input.area, unit);
    let to;
    for (let i = 0; i < 30; i++) {
      to = {
        x: mix(room.left, Math.max(room.left, room.right), this.random()),
        y: mix(room.top, Math.max(room.top, room.bottom), this.random()),
      };
      const far = Math.hypot(to.x - this.x, to.y - this.y) / unit;
      if (far > least && far < most && Math.hypot(to.x - input.x, to.y - 45 * unit - input.y) > NEAR * unit) break;
    }
    return to;
  }

  // The steps while dragging. It keeps facing the pointer and so walks backwards when towed the other way.
  trudge(dt) {
    const { haul, went } = this,
      k = 1 - Math.exp(-dt * 12);
    if (dt > 0) {
      haul.x = mix(haul.x, went.x / dt, k);
      haul.y = mix(haul.y, went.y / dt, k);
    }
    const speed = Math.hypot(haul.x, haul.y),
      // Sideways it turns more, so that the steps go where it goes.
      aside = speed > 1 ? Math.abs(haul.x) / speed : 0;
    haul.much = smooth(speed, 6, 40);
    // A pause does not change how it holds on.
    if (speed > 20) haul.upright = mix(haul.upright, steep(haul.x, haul.y), 1 - Math.exp(-dt * 7));
    this.yaw += turnBy(this.yaw, -mix(mix(0.45, 1.05, haul.much * aside), 1.05, haul.upright) * this.side) * k;
    const ahead = speed > 1 ? (haul.x * Math.sin(this.yaw) + haul.y * Math.cos(this.yaw)) / speed : 0;
    if (Math.abs(ahead) > 0.2) haul.way = Math.sign(ahead);
    // Faster steps than this could not be made out.
    haul.t += haul.way * Math.min(speed / MOVES.haul.stride, 3.2) * dt;
  }

  // Puts both hands on the tip, as far as the drag goes up or down.
  grasp(q) {
    const { x, y } = this.tip,
      [c, s] = [Math.cos(this.yaw), Math.sin(this.yaw)],
      // As deep in the scene as it is straight in front of the body.
      z = clamp((x * c) / (Math.abs(s) > 0.1 ? s : -0.1 * this.side), 8, 26),
      hand = { x: x * c - z * s, y: (z * VIEW_Y - y) / VIEW_Z - HAND, z: x * s + z * c },
      { upright } = this.haul,
      held = clone(q);
    for (const [arm, way] of [
      ["armL", 1],
      ["armR", -1],
    ])
      Object.assign(held[arm], { x: hand.x + 4 * way, y: hand.y + 1.5 * way, z: hand.z });
    return blend(q, held, upright);
  }

  // Jumps to where the hand gets to the tip, and is there when it lands. The tip may still move until then.
  lunge(input, dt, unit) {
    this.speed = 0;
    if (!this.landed) {
      const spot = this.strike(input, unit),
        left = Math.max(0, SLAP_AT - this.t) * MOVES[this.move].seconds,
        k = Math.min(1, (2.5 * dt) / Math.max(left, 1e-6));
      this.x = mix(this.x, spot.x, k);
      this.y = mix(this.y, spot.y, k);
      this.hit = { x: clamp((input.x - this.x) / unit, -80, 80), y: clamp((input.y - this.y) / unit, -112, 30), up: this.under ? 1 : 0 };
    }
    this.yaw += turnBy(this.yaw, this.under ? this.toward(input, unit).yaw : -0.7 * this.side) * (1 - Math.exp(-dt * 20));
  }
  // The same place as the hand's pose needs it: in the space of the turned body.
  aim() {
    const { x, y, up } = this.hit,
      // In front of the body, and farther out when it would be below the floor otherwise. Overhead that
      // is away from the viewer.
      z = up ? -24 : Math.max(20, (y + HAND * VIEW_Z) / VIEW_Y),
      [c, s] = [Math.cos(this.yaw), Math.sin(this.yaw)];
    return { x: x * c - z * s, y: (z * VIEW_Y - y) / VIEW_Z - HAND, z: x * s + z * c, up };
  }

  // What to do when there is nothing to do.
  rest(input) {
    if (this.going || this.busy || this.rolling || this.move === "tug") return;
    if (this.typing && !["sleep", "lieDown"].includes(this.move)) return this.play("type");
    if (input.waiting && this.may("loading")) return this.play("loading");
    if (["sleep", "lieDown"].includes(this.move)) return;
    this.play(this.idle > SLEEP_AFTER && this.may("sleep") ? "lieDown" : this.idle > SIT_AFTER && this.may("sit") ? "sit" : "idle");
  }

  advance(dt) {
    const move = MOVES[this.move];
    if (this.move === "type") {
      // One tap for each press.
      const go = Math.min(this.taps, clamp(this.taps * 7, 4, 11) * dt);
      this.taps -= go;
      this.t += go / move.taps;
    } else if (move.seconds) this.t += dt / move.seconds;
    if (this.slapping && !this.landed && this.t >= SLAP_AT) {
      this.landed = true;
      this.events.push("slap");
    }
    if (!move.loop && this.t >= 1) this.play(move.next || "idle");

    const { pose } = MOVES[this.move],
      t = this.rolling ? this.roll.at : MOVES[this.move].loop ? this.t % 1 : this.t;
    let q = this.slapping ? pose(t, this.aim()) : pose(t);
    if (this.move === "tug" && this.haul) q = this.grasp(blend(q, MOVES.haul.pose(this.haul.t), this.haul.much));
    this.fade = Math.min(1, this.fade + dt / FADE);
    if (this.old && this.fade < 1) q = blend(this.old, q, this.fade * this.fade * (3 - 2 * this.fade));
    else this.old = null;
    this.pose = q;
  }

  // The direction from its head to the tip of the pointer.
  toward(input, unit) {
    const x = (input.x - this.x) / unit;
    if (this.under) return { yaw: Math.atan2(x, (input.y - this.y) / unit), pitch: -1.1 };
    const up = -(input.y - this.y) / unit - 55,
      // The tip counts as nearer to the viewer than the sheep, so that its face stays in sight.
      near = 45 + 0.25 * Math.hypot(x, up),
      y = up * VIEW_Z + near * VIEW_Y,
      z = Math.max(20, near * VIEW_Z - up * VIEW_Y);
    return { yaw: Math.atan2(x, z), pitch: -Math.atan2(y, Math.hypot(x, z)) };
  }
  // The head turns to the tip, and the eyes go the rest of the way.
  glance(input, dt, unit) {
    const tip = this.stroll ? { yaw: this.stroll.gaze, pitch: 0 } : this.toward(input, unit),
      yaw = turnBy(this.yaw, this.going ? this.heading : tip.yaw),
      { pitch } = tip,
      head = { yaw: clamp(0.75 * yaw, -0.8, 0.8), pitch: clamp(0.6 * pitch, this.under ? -0.6 : -0.35, 0.3) },
      weight = GAZE[this.move] || 0,
      to = {
        yaw: weight * head.yaw,
        pitch: weight * head.pitch,
        x: weight * clamp(2.2 * (yaw - head.yaw), -1, 1),
        y: weight * clamp(-2.2 * (pitch - head.pitch), -1, 1),
      },
      k = 1 - Math.exp(-dt * 14);
    for (const key in to) this.look[key] = mix(this.look[key], to[key], k);
  }
  // The pose with everything that comes on top of the move.
  picture() {
    const { pose, look } = this,
      q = { ...pose, root: { ...pose.root }, head: { ...pose.head }, eyes: { ...pose.eyes } };
    q.root.yaw += this.yaw;
    q.head.yaw += look.yaw;
    q.head.pitch += look.pitch;
    if (GAZE[this.move]) Object.assign(q.eyes, { lookX: look.x, lookY: look.y });
    return q;
  }
}
