// Everything that flies about the sheep: confetti, notes, stars, sleepy letters and its speech bubble.
import { TAU, clamp, smooth } from "./space.js";

const COLOURS = ["#FF5D8F", "#FFC53D", "#3DC9A5", "#4F9DFF", "#A06BFF", "#FF8A3D"],
  PAPER = "#FBF9F5",
  INK = "#1B1820",
  pick = (list) => list[Math.floor(Math.random() * list.length)],
  spread = (a, b) => a + Math.random() * (b - a);

// Draws a shape with a pale rim, so that it can be seen on any background.
function rimmed(g, colour, rim, path) {
  g.beginPath();
  path();
  g.lineJoin = g.lineCap = "round";
  g.strokeStyle = PAPER;
  g.lineWidth = 2 * rim;
  g.stroke();
  g.fillStyle = colour;
  g.fill();
}
const star = (g, r) => {
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU - TAU / 4,
      l = i % 2 ? 0.48 * r : r;
    g.lineTo(l * Math.cos(a), l * Math.sin(a));
  }
  g.closePath();
};
const note = (g) => {
  g.ellipse(-2, 4, 3, 2.3, -0.4, 0, TAU);
  g.moveTo(0.1, 4);
  g.lineTo(0.1, -7);
  g.lineTo(5.5, -5);
  g.lineTo(5.5, -2);
  g.lineTo(1.7, -3.6);
  g.lineTo(1.7, 4);
  g.closePath();
};

export class Effects {
  constructor() {
    this.bits = [];
    this.wait = 0;
    this.clock = 0;
  }

  confetti(x, y, count, force) {
    for (let i = 0; i < count; i++) {
      const a = spread(-0.92, -0.08) * Math.PI,
        v = force * spread(0.45, 1);
      this.bits.push({
        kind: Math.random() < 0.18 ? "star" : "paper",
        x, y,
        vx: v * Math.cos(a), vy: v * Math.sin(a),
        turn: spread(0, TAU), spin: spread(-7, 7), flip: spread(0, TAU),
        colour: pick(COLOURS), size: spread(2.2, 3.8), age: 0, life: spread(1.3, 2.3),
      });
    }
  }
  float(kind, x, y, more) {
    this.bits.push({ kind, x, y, vx: spread(4, 9), vy: -15, turn: 0, spin: 0, age: 0, life: 2.4, size: 1, colour: pick(COLOURS), ...more });
  }

  // Something the brain has reported. `at` says where the head and mouth are, and `at.hit` where a slap lands.
  event(name, at) {
    if (name === "twirl") this.confetti(at.head.x, at.head.y, 34, 150);
    if (name === "slap") this.bits.push({ kind: "ring", ...at.hit, vx: 0, vy: 0, age: 0, life: 0.38 });
    if (name === "call") this.bits.push({ kind: "bubble", x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1.35 });
  }

  step(dt, move, at) {
    this.clock += dt;
    this.wait -= dt;
    if (this.wait <= 0) {
      if (move === "twirl") {
        this.wait = 0.3;
        const s = pick([-1, 1]);
        this.float("note", s * spread(30, 48), at.head.y + spread(-10, 20), { vx: 7 * s, life: 1.5 });
        this.confetti(at.head.x, at.head.y - 20, 5, 110);
      } else if (move === "sleep") {
        this.wait = 1.05;
        this.float("z", at.top.x + 14, at.top.y + 12, { colour: "#5B6BB5" });
      } else this.wait = 0.1;
    }
    for (const b of this.bits) {
      b.age += dt;
      if (b.kind === "paper" || b.kind === "star") {
        b.vy += 190 * dt;
        b.vx *= Math.exp(-1.6 * dt);
        b.vy *= Math.exp(-2.2 * dt);
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.turn += b.spin * dt || 0;
    }
    this.bits = this.bits.filter((b) => b.age < b.life);
  }
  get quiet() {
    return !this.bits.length;
  }

  draw(g, move, at) {
    if (move === "dizzy") this.stars(g, at);
    if (move === "loading") this.dots(g, at);
    for (const b of this.bits) {
      const k = b.age / b.life;
      g.save();
      g.translate(b.x, b.y);
      g.globalAlpha = 1 - smooth(k, 0.7, 1);
      if (b.kind === "paper") {
        g.rotate(b.turn);
        g.scale(1, 0.25 + 0.75 * Math.abs(Math.cos(b.flip + 6 * b.age)));
        rimmed(g, b.colour, 0.7, () => g.rect(-b.size, -0.6 * b.size, 2 * b.size, 1.2 * b.size));
      } else if (b.kind === "star") {
        g.rotate(b.turn);
        rimmed(g, b.colour, 0.9, () => star(g, 1.3 * b.size));
      } else if (b.kind === "note") {
        g.rotate(0.25 * Math.sin(5 * b.age));
        rimmed(g, b.colour, 1.4, () => note(g));
      } else if (b.kind === "z") this.letter(g, b, k);
      else if (b.kind === "ring") this.ring(g, k);
      else this.bubble(g, b, at);
      g.restore();
    }
  }

  letter(g, b, k) {
    const s = 0.7 + 0.9 * k;
    g.translate(3 * Math.sin(3 * b.age), 0);
    g.scale(s, s);
    g.globalAlpha *= smooth(k, 0, 0.12);
    g.lineJoin = g.lineCap = "round";
    for (const [width, colour] of [
      [5, PAPER],
      [2, b.colour],
    ]) {
      g.lineWidth = width;
      g.strokeStyle = colour;
      g.beginPath();
      g.moveTo(-3.4, -4);
      g.lineTo(3.4, -4);
      g.lineTo(-3.4, 4);
      g.lineTo(3.4, 4);
      g.stroke();
    }
  }
  ring(g, k) {
    // Coloured sparks round the place where the hand came down.
    COLOURS.forEach((colour, i) => {
      const a = ((i + 0.5) / COLOURS.length) * TAU,
        from = 9 + 15 * Math.sqrt(k),
        to = from + 7 * (1 - k);
      g.lineCap = "round";
      for (const [width, c] of [
        [4.4, PAPER],
        [2.2, colour],
      ]) {
        g.lineWidth = width;
        g.strokeStyle = c;
        g.beginPath();
        g.moveTo(from * Math.cos(a), from * Math.sin(a));
        g.lineTo(to * Math.cos(a), to * Math.sin(a));
        g.stroke();
      }
    });
  }
  bubble(g, b, at) {
    const pop = clamp(b.age / 0.14),
      s = pop * (1 + 0.25 * Math.sin(Math.PI * pop)),
      w = 27,
      h = 12;
    g.translate(at.top.x, at.top.y - 24);
    g.scale(s, s);
    g.rotate(0.03 * Math.sin(38 * b.age) * (1 - smooth(b.age, 0.5, 1)));
    const path = (grow) => {
      g.beginPath();
      g.roundRect(-w - grow, -h - grow, 2 * (w + grow), 2 * (h + grow), h);
      g.moveTo(6 + grow, h - 1);
      g.lineTo(0, h + 8 + 1.6 * grow);
      g.lineTo(-6 - grow, h - 1);
      g.closePath();
    };
    for (const [grow, colour] of [
      [3.4, PAPER],
      [1.6, INK],
      [0, "#FFFFFF"],
    ]) {
      path(grow);
      g.fillStyle = colour;
      g.fill();
    }
    g.fillStyle = INK;
    g.font = '900 14px "BIZ UDPGothic", "Yu Gothic UI", sans-serif';
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("メェ〜！", 1, 1);
  }
  stars(g, at) {
    for (let i = 0; i < 5; i++) {
      const a = 4.2 * this.clock + (i / 5) * TAU;
      g.save();
      g.translate(at.top.x + 31 * Math.cos(a), at.top.y + 8 + 8 * Math.sin(a));
      g.scale(1 + 0.2 * Math.sin(a), 1 + 0.2 * Math.sin(a));
      rimmed(g, COLOURS[i], 1.3, () => star(g, 4.6));
      g.restore();
    }
  }
  dots(g, at) {
    for (let i = 0; i < 3; i++) {
      const up = Math.max(0, Math.sin(TAU * (0.9 * this.clock - 0.16 * i)));
      rimmed(g, COLOURS[i], 1.4, () => g.arc(at.top.x + 11 * (i - 1), at.top.y - 9 - 7 * up, 3.4, 0, TAU));
    }
  }
}
