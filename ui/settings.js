// The settings page. Changes take effect at once.
import { COATS, coatOf } from "./coats.js";
import { Effects } from "./effects.js";
import { MOVES, blend } from "./moves.js";
import { drawSheep, landmarks } from "./sheep.js";

const { invoke } = window.__TAURI__.core,
  $ = (id) => document.getElementById(id),
  tell = (error) => ($("error").textContent = error ? `保存できませんでした: ${error}` : ""),
  settings = await invoke("get_settings");

let saving;
function save() {
  // Sliders change many times in a row; once in a while is enough.
  clearTimeout(saving);
  saving = setTimeout(() => invoke("set_settings", { next: settings }).then(() => tell(""), tell), 60);
}

for (const [id, coat] of Object.entries(COATS)) {
  const label = document.createElement("label"),
    input = Object.assign(document.createElement("input"), { type: "radio", name: "coat", value: id, checked: coat === coatOf(settings.coat) }),
    swatch = document.createElement("i");
  swatch.style.background = `linear-gradient(135deg, ${coat.fur} 50%, ${coat.skin} 50%)`;
  input.addEventListener("change", () => {
    settings.coat = id;
    save();
  });
  label.append(input, swatch, coat.label);
  $("coats").append(label);
}
for (const id of ["size", "volume"]) {
  $(id).value = settings[id];
  $(id).addEventListener("input", () => {
    settings[id] = Number($(id).value);
    save();
  });
}
$("border").checked = settings.border;
$("border").addEventListener("change", () => {
  settings.border = $("border").checked;
  save();
});
$("autostart").checked = await invoke("get_autostart");
$("autostart").addEventListener("change", async () => {
  try {
    await invoke("set_autostart", { on: $("autostart").checked });
    tell("");
  } catch (error) {
    $("autostart").checked = !$("autostart").checked;
    tell(error);
  }
});

// ---- The sheep on its stage ----

const stage = $("stage"),
  g = stage.getContext("2d"),
  effects = new Effects();
let move = "idle",
  t = 0,
  fade = 1,
  old = null,
  pose = MOVES.idle.pose(0),
  before = performance.now();
function play(name) {
  old = pose;
  fade = 0;
  move = name;
  t = 0;
}
for (const button of document.querySelectorAll("[data-do]"))
  button.addEventListener("click", () => {
    play(button.dataset.do);
    effects.event(button.dataset.do, landmarks(pose));
    invoke("perform", { name: button.dataset.do }).catch(console.error);
  });

function frame(now) {
  requestAnimationFrame(frame);
  if (now - before < 28) return;
  const dt = Math.min(0.1, (now - before) / 1000);
  before = now;
  t += dt / MOVES[move].seconds;
  if (!MOVES[move].loop && t >= 1) play("idle");
  fade = Math.min(1, fade + dt / 0.16);
  pose = MOVES[move].pose(t % 1);
  if (fade < 1) pose = blend(old, pose, fade);

  const dpr = devicePixelRatio,
    [w, h] = [Math.round(stage.clientWidth * dpr), Math.round(stage.clientHeight * dpr)],
    unit = 1.7 * settings.size * dpr;
  if (stage.width !== w || stage.height !== h) Object.assign(stage, { width: w, height: h });
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(unit, 0, 0, unit, w / 2, h * 0.7);
  drawSheep(g, pose, { coat: coatOf(settings.coat), border: settings.border, pixel: 1 / unit });
  const at = landmarks(pose);
  effects.step(dt, move, at);
  effects.draw(g, move, at);
}
requestAnimationFrame(frame);
