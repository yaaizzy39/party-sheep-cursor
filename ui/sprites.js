// Pictures of a sheep that are kept once they have been drawn: working one out takes long, showing it again does not.
import { TAU, clamp } from "./space.js";
import { MOVES } from "./moves.js";
import { drawSheep } from "./sheep.js";

const WAYS = 16, // directions it can face
  STEPS = { walk: 12, run: 12, roll: 30, type: 24 }, // pictures in one round of what does not go by time
  PER_SECOND = 12,
  // What a picture shows, in the sheep's units: from the feet to either side, up and down.
  ROOM = { side: 85, up: 150, down: 32 },
  MOST_BYTES = 48 * 1024 * 1024;

const framesOf = (move) => STEPS[move] || Math.round(MOVES[move].seconds * PER_SECOND);

export class Sprites {
  constructor() {
    this.kept = new Map(); // the one used last comes last
    this.bytes = 0;
  }
  clear() {
    for (const picture of this.kept.values()) picture.close();
    this.kept.clear();
    this.bytes = 0;
  }
  // The name of the picture for a move at a time, seen from a side.
  static key({ move, t, yaw }) {
    const frames = framesOf(move),
      frame = MOVES[move].loop ? Math.floor(t * frames) % frames : clamp(Math.floor(t * frames), 0, frames - 1),
      way = ((Math.round((yaw / TAU) * WAYS) % WAYS) + WAYS) % WAYS;
    return `${move} ${frame} ${way}`;
  }
  // `unit` is how many pixels one of the sheep's units has, and `look` is what drawSheep wants to know.
  get(key, unit, look) {
    let picture = this.kept.get(key);
    if (picture) this.kept.delete(key);
    else {
      const [move, frame, way] = key.split(" "),
        pose = MOVES[move].pose(Number(frame) / framesOf(move)),
        canvas = new OffscreenCanvas(Math.ceil(2 * ROOM.side * unit), Math.ceil((ROOM.up + ROOM.down) * unit)),
        g = canvas.getContext("2d");
      pose.root.yaw += (Number(way) / WAYS) * TAU;
      g.setTransform(unit, 0, 0, unit, Math.round(ROOM.side * unit), Math.round(ROOM.up * unit));
      drawSheep(g, pose, { ...look, pixel: 1 / unit });
      picture = canvas.transferToImageBitmap();
      this.bytes += 4 * picture.width * picture.height;
    }
    this.kept.set(key, picture);
    for (const [old, { width, height }] of this.kept) {
      if (this.bytes <= MOST_BYTES || old === key) break;
      this.kept.get(old).close();
      this.kept.delete(old);
      this.bytes -= 4 * width * height;
    }
    return picture;
  }
  // Shows it with the feet at x, y, in pixels.
  draw(g, x, y, key, unit, look) {
    g.drawImage(this.get(key, unit, look), Math.round(x) - Math.round(ROOM.side * unit), Math.round(y) - Math.round(ROOM.up * unit));
  }
}
