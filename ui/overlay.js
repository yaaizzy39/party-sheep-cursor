// The small see-through window that the sheep lives in. It moves about the screen together with the sheep.
import { Brain } from "./brain.js";
import { Effects } from "./effects.js";
import { Line } from "./line.js";
import { Sound } from "./sound.js";
import { readCharacters } from "./character.js";
import { coatOf } from "./coats.js";
import { setCharacters, topOf } from "./outfits.js";
import { drawSheep, landmarks } from "./sheep.js";
import { noticeOf } from "./timer.js";

const { invoke } = window.__TAURI__.core,
  { listen } = window.__TAURI__.event,
  stage = document.getElementById("stage"),
  g = stage.getContext("2d"),
  effects = new Effects(),
  sound = new Sound(),
  // Those that walk behind it. Each has a window of its own, see party.js.
  line = new Line(),
  party = new BroadcastChannel("party"),
  // Where in the window the feet are, as shares of its size.
  FEET = { x: 0.5, y: 0.8 },
  NOTICE_TALL = 76; // pixels over the head that the bubble of a timer takes

let settings = await invoke("get_settings"),
  brain = null,
  shown = true;
const apply = (next) => {
  settings = next;
  sound.volume = settings.volume;
};
apply(settings);
const dress = () => invoke("get_characters").then((texts) => setCharacters(readCharacters(texts)), console.error);
await dress();
await listen("characters", dress);
await listen("settings", ({ payload }) => apply(payload));
await listen("do", ({ payload }) => shown && brain?.ask(payload));
await listen("shown", ({ payload }) => {
  shown = payload;
  if (shown) return;
  sound.hush();
  // Who hides the sheep has seen what it had to tell.
  brain?.notices.shift();
});
await listen("timer", ({ payload }) => brain?.tell(noticeOf(payload), payload));
sound.start();

function draw() {
  const dpr = devicePixelRatio,
    [w, h] = [Math.round(innerWidth * dpr), Math.round(innerHeight * dpr)],
    unit = settings.size * dpr;
  if (stage.width !== w || stage.height !== h) Object.assign(stage, { width: w, height: h });
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(unit, 0, 0, unit, Math.round(w * FEET.x), Math.round(h * FEET.y));
  const pose = brain.picture();
  drawSheep(g, pose, { coat: coatOf(settings.coat, settings), outfit: settings.outfit, border: settings.border, pixel: 1 / unit });
  effects.draw(g, brain.move, landmarks(pose, settings.outfit), brain.notice && { ...brain.notice.what, px: 1 / settings.size, room: sight(w, h, unit) });
}
// What can be seen of the window, from the feet and in the sheep's units.
function sight(w, h, unit) {
  const { x, y, last } = brain,
    { left, top, right, bottom } = last.area,
    room = { left: -w * FEET.x, top: -h * FEET.y, right: w * (1 - FEET.x) };
  // The pointer may be on another screen than the sheep.
  if (x >= left && x <= right && y >= top && y <= bottom) {
    room.left = Math.max(room.left, left - x);
    room.top = Math.max(room.top, top - y);
    room.right = Math.min(room.right, right - x);
  }
  return { left: room.left / unit, top: room.top / unit, right: room.right / unit };
}

// Tells those behind what to show. One that hides what the user is looking at can be seen through.
function call() {
  if (!line.behind.length) return;
  const { last, line: typed, shy } = brain,
    unit = settings.size * devicePixelRatio,
    boxes = [{ left: last.x, right: last.x, top: last.y, bottom: last.y }];
  // Where they found no place to go they stay pale in a pause too.
  if (typed) boxes.push(brain.typed(unit).near);
  else if (line.aside) boxes.push(line.aside.what.near);
  if (shy && brain.hold) boxes.push(brain.selection(last).near);
  party.postMessage(line.behind.map((one) => ({ move: one.move, t: one.t, yaw: one.yaw, veiled: boxes.some((box) => brain.hides(one, box, 0, unit)) })));
}

// Looks at the pointer, lets the sheep react and puts the window where the sheep is.
let before = performance.now(),
  drawn = 0;
async function frame(now) {
  // Quiet moments need fewer pictures.
  const pace = brain?.going || line.going || brain?.hold || brain?.slapping || brain?.move === "type" ? 0 : brain?.move === "sleep" ? 70 : 28;
  // While hidden it rests, and makes no sound.
  if (shown && now - before >= pace) {
    const dt = Math.min(0.1, (now - before) / 1000),
      dpr = devicePixelRatio,
      cornerAt = ({ x, y }) => ({
        x: Math.round(x - Math.round(innerWidth * dpr * FEET.x)),
        y: Math.round(y - Math.round(innerHeight * dpr * FEET.y)),
      }),
      // While dragging, the place is relative to the pointer, and the window goes along with it by itself.
      corner = brain && cornerAt(brain.grip || brain),
      held = !!brain?.grip;
    before = now;
    try {
      const input = await invoke("tick", {
        corner,
        held,
        line: brain && line.behind.length ? { places: line.behind.map(({ x, y }) => [x, y]), order: line.order } : null,
      });
      if (!brain) {
        brain = new Brain(input, settings.size * dpr);
        invoke("watch_timers").catch(console.error);
      }
      brain.above = NOTICE_TALL / settings.size + topOf(settings.outfit) - 36;
      brain.off = settings.off;
      brain.step(dt, input, settings.size * dpr);
      line.step(brain, settings.party.length, input.area, dt, settings.size * dpr, settings.loose);
      const at = { ...landmarks(brain.pose, settings.outfit), hit: brain.hit };
      for (const name of brain.events) {
        effects.event(name, at);
        // On a stroll it plays by itself, perhaps during a call or a film, so it keeps quiet.
        // It may also have been hidden while this picture was being made.
        if (shown && !brain.stroll) sound.play(name);
      }
      effects.step(dt, brain.move, at);
      if (now - drawn > 24) {
        drawn = now;
        draw();
        call();
      }
    } catch (error) {
      console.error(error);
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
