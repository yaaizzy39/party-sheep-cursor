// The small see-through window that the sheep lives in. It moves about the screen together with the sheep.
import { Brain } from "./brain.js";
import { Effects } from "./effects.js";
import { Sound } from "./sound.js";
import { coatOf } from "./coats.js";
import { drawSheep, landmarks } from "./sheep.js";

const { invoke } = window.__TAURI__.core,
  { listen } = window.__TAURI__.event,
  stage = document.getElementById("stage"),
  g = stage.getContext("2d"),
  effects = new Effects(),
  sound = new Sound(),
  // Where in the window the feet are, as shares of its size.
  FEET = { x: 0.5, y: 0.8 };

let settings = await invoke("get_settings"),
  brain = null,
  shown = true;
const apply = (next) => {
  settings = next;
  sound.volume = settings.volume;
};
apply(settings);
await listen("settings", ({ payload }) => apply(payload));
await listen("do", ({ payload }) => shown && brain?.ask(payload));
await listen("shown", ({ payload }) => {
  shown = payload;
  if (!shown) sound.hush();
});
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
  drawSheep(g, pose, { coat: coatOf(settings.coat, settings), border: settings.border, pixel: 1 / unit });
  effects.draw(g, brain.move, landmarks(pose));
}

// Looks at the pointer, lets the sheep react and puts the window where the sheep is.
let before = performance.now(),
  drawn = 0;
async function frame(now) {
  // Quiet moments need fewer pictures.
  const pace = brain?.going || brain?.hold || brain?.slapping || brain?.move === "type" ? 0 : brain?.move === "sleep" ? 70 : 28;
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
      const input = await invoke("tick", { corner, held });
      brain ??= new Brain(input, settings.size * dpr);
      brain.off = settings.off;
      brain.step(dt, input, settings.size * dpr);
      const at = { ...landmarks(brain.pose), hit: brain.hit };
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
      }
    } catch (error) {
      console.error(error);
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
