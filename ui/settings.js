// The settings page. Changes take effect at once.
import { ACTIONS } from "./actions.js";
import { COATS, coatOf } from "./coats.js";
import { Effects } from "./effects.js";
import { MOVES, blend } from "./moves.js";
import { drawSheep, landmarks } from "./sheep.js";
import { LONGEST_TEXT, MOST_TIMERS, USUAL_TEXT, clockOf, inMinutes, leftUntil, nextTime } from "./timer.js";

const { invoke } = window.__TAURI__.core,
  { listen } = window.__TAURI__.event,
  $ = (id) => document.getElementById(id),
  tell = (error) => ($("error").textContent = error ? `保存できませんでした: ${error}` : ""),
  settings = await invoke("get_settings");

let saving;
function save() {
  // Sliders change many times in a row; once in a while is enough.
  clearTimeout(saving);
  saving = setTimeout(() => invoke("set_settings", { next: settings }).then(() => tell(""), tell), 60);
}

// A look is a ready-made coat, with colours of the user's own in place of its wool or body.
const OWN = ["fur", "skin"],
  MOST_SAVED = 24,
  same = (a, b) => ["coat", ...OWN].every((key) => a[key] === b[key]),
  look = () => ({ coat: settings.coat, fur: settings.fur, skin: settings.skin }),
  ready = Object.entries(COATS).map(([coat, { label }]) => ({ label, look: { coat, fur: "", skin: "" } }));
let choices = [];

function showColours() {
  const coat = coatOf(settings.coat, settings);
  for (const part of OWN) {
    $(part).value = coat[part].toLowerCase();
    $(`${part}-code`).textContent = coat[part].toUpperCase();
  }
  for (const choice of choices) choice.input.checked = same(choice.look, settings);
  $("keep").disabled = choices.some((choice) => choice.input.checked) || settings.saved.length >= MOST_SAVED;
}
function listLooks() {
  const saved = settings.saved.map((look, i) => ({ label: `保存 ${i + 1}`, look, saved: true }));
  choices = [...ready, ...saved].map(({ label, look, saved }) => {
    const box = document.createElement("div"),
      name = document.createElement("label"),
      input = Object.assign(document.createElement("input"), { type: "radio", name: "coat" }),
      swatch = document.createElement("i"),
      { fur, skin } = coatOf(look.coat, look);
    swatch.style.background = `linear-gradient(135deg, ${fur} 50%, ${skin} 50%)`;
    input.addEventListener("change", () => {
      Object.assign(settings, look);
      showColours();
      save();
    });
    name.append(input, swatch, label);
    box.append(name);
    if (saved) {
      // Only shown on the chosen look, whose colours stay on the sheep: a slip can be undone by saving again.
      const remove = Object.assign(document.createElement("button"), { type: "button", textContent: "×", title: "この配色を削除", ariaLabel: `${label}を削除` });
      remove.addEventListener("click", () => {
        settings.saved = settings.saved.filter((other) => other !== look);
        listLooks();
        $("keep").focus();
        save();
      });
      box.append(remove);
    }
    return { look, input, box };
  });
  $("coats").replaceChildren(...choices.map((choice) => choice.box));
  showColours();
}
for (const part of OWN)
  $(part).addEventListener("input", () => {
    settings[part] = $(part).value;
    showColours();
    save();
  });
$("keep").addEventListener("click", () => {
  settings.saved = [...settings.saved, look()];
  listLooks();
  choices.at(-1).input.focus();
  save();
});
listLooks();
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
for (const [title, actions] of Object.entries(ACTIONS)) {
  const group = document.createElement("fieldset"),
    legend = Object.assign(document.createElement("legend"), { textContent: title });
  group.append(legend);
  for (const [name, [label, hint]] of Object.entries(actions)) {
    const row = Object.assign(document.createElement("label"), { className: "check" }),
      box = Object.assign(document.createElement("input"), { type: "checkbox", name, checked: !settings.off.includes(name) }),
      text = document.createElement("span");
    text.append(label);
    if (hint) text.append(Object.assign(document.createElement("small"), { textContent: hint }));
    box.addEventListener("change", () => {
      settings.off = settings.off.filter((other) => other !== name);
      if (!box.checked) settings.off.push(name);
      save();
    });
    row.append(box, text);
    group.append(row);
  }
  $("actions").append(group);
}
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

// ---- The shortcut that shows or hides the sheep ----

const HOTKEY_HINT = "隠している間は、ふつうのマウスポインターだけになります。変えるには、キーの表示を押します。",
  KEY_NAMES = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→" },
  keyName = (code) => KEY_NAMES[code] || code.replace(/^(Key|Digit)/, "");
let asking = false;
function showHotkey(note = HOTKEY_HINT) {
  $("hotkey").textContent = asking ? "キーを押してください" : settings.hotkey ? settings.hotkey.split("+").map(keyName).join(" + ") : "なし";
  $("hotkey").classList.toggle("asking", asking);
  $("no-hotkey").disabled = !settings.hotkey;
  $("hotkey-note").textContent = note;
}
function ask(on) {
  asking = on;
  showHotkey(on ? "Ctrl、Alt、Shift のうち 2 つ以上と、文字、数字、F1〜F12、矢印のどれかを組み合わせます。Esc でやめます。" : undefined);
}
async function setHotkey(hotkey) {
  asking = false;
  try {
    await invoke("set_hotkey", { hotkey });
    settings.hotkey = hotkey;
    showHotkey();
  } catch (error) {
    console.error(error);
    showHotkey("設定できませんでした。ほかのアプリが使っているかもしれません。別の組み合わせをお試しください。");
  }
}
$("hotkey").addEventListener("click", () => ask(!asking));
$("hotkey").addEventListener("blur", () => asking && ask(false));
$("no-hotkey").addEventListener("click", () => setHotkey(""));
$("hotkey").addEventListener("keydown", (event) => {
  if (!asking || event.key === "Tab") return;
  event.preventDefault();
  if (event.code === "Escape") return ask(false);
  const held = [event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift"].filter(Boolean);
  // With a single one, it would take away the likes of Ctrl+C from every program.
  if (event.repeat || event.metaKey || held.length < 2 || !/^(Key[A-Z]|Digit\d|F([1-9]|1[0-2])|Arrow\w+)$/.test(event.code)) return;
  setHotkey([...held, event.code].join("+"));
});
showHotkey((await invoke("hotkey_works")) ? undefined : "このキーは、ほかのアプリが使っているため効きません。別の組み合わせに変えてください。");

// ---- Timers ----

const TIMER_HINT = "時間になると、シープくんが吹き出しと音で知らせます。ポインターでシープくんの上を通ると、吹き出しが閉じます。";
let timers = [];
function noteTimer(wrong) {
  $("timer-note").textContent = wrong || TIMER_HINT;
  $("timer-note").classList.toggle("wrong", !!wrong);
}
function countDown() {
  for (const { at, left } of timers) left.textContent = `${clockOf(at)}・${leftUntil(at)}`;
}
function listTimers(list) {
  timers = list.map((timer) => ({ ...timer, left: document.createElement("small") }));
  $("timers").replaceChildren(
    ...timers.map(({ id, text, left }) => {
      const row = document.createElement("li"),
        what = document.createElement("span"),
        words = text || USUAL_TEXT,
        remove = Object.assign(document.createElement("button"), { type: "button", textContent: "取り消す", ariaLabel: `「${words}」を取り消す` });
      what.append(words, left);
      remove.addEventListener("click", () =>
        invoke("remove_timer", { id }).then(
          () => $("words").focus(),
          (error) => {
            console.error(error);
            noteTimer("取り消しを保存できませんでした。");
          },
        ),
      );
      row.append(what, remove);
      return row;
    }),
  );
  $("set-timer").disabled = timers.length >= MOST_TIMERS;
  countDown();
}
$("words").maxLength = LONGEST_TEXT;
$("words").placeholder = `お知らせの言葉（空欄なら「${USUAL_TEXT}」）`;
{
  const soon = new Date(Date.now() + 3600000);
  $("clock").value = `${String(soon.getHours()).padStart(2, "0")}:00`;
}
for (const [radio, field] of [
  ["by-minutes", "minutes"],
  ["by-clock", "clock"],
])
  for (const event of ["focus", "input"]) $(field).addEventListener(event, () => ($(radio).checked = true));
$("timer").addEventListener("submit", async (event) => {
  event.preventDefault();
  const minutes = $("by-minutes").checked,
    field = $(minutes ? "minutes" : "clock");
  if (!field.value || !field.checkValidity()) {
    noteTimer(minutes ? "1〜1440 の整数を入れてください。" : "時刻を入れてください。");
    return field.focus();
  }
  try {
    await invoke("add_timer", { at: minutes ? inMinutes(Number(field.value)) : nextTime(field.value), text: $("words").value });
    $("words").value = "";
    noteTimer();
  } catch (error) {
    console.error(error);
    noteTimer("セットできませんでした。");
  }
});
noteTimer();
await listen("timers", ({ payload }) => listTimers(payload));
await listen("show-timers", () => {
  $("timer").scrollIntoView();
  $("minutes").focus();
});
listTimers(await invoke("get_timers"));
setInterval(countDown, 1000);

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
  drawSheep(g, pose, { coat: coatOf(settings.coat, settings), border: settings.border, pixel: 1 / unit });
  const at = landmarks(pose);
  effects.step(dt, move, at);
  effects.draw(g, move, at);
}
requestAnimationFrame(frame);
