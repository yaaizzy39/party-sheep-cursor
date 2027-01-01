// The settings page. Changes take effect at once.
import { ACTIONS, ON_STROLL } from "./actions.js";
import { readCharacter, readCharacters } from "./character.js";
import { COATS, coatOf } from "./coats.js";
import { Effects } from "./effects.js";
import { MOST_BEHIND } from "./line.js";
import { MOVES, blend } from "./moves.js";
import { allOutfits, nameOf, outfitOf, setCharacters, topOf } from "./outfits.js";
import { drawSheep, landmarks } from "./sheep.js";
import "./timers.js";

const { invoke } = window.__TAURI__.core,
  { listen } = window.__TAURI__.event,
  $ = (id) => document.getElementById(id),
  tell = (error) => ($("error").textContent = error ? `保存できませんでした: ${error}` : ""),
  settings = await invoke("get_settings");

// ---- Tabs ----

const TABS = ["sheep", "timers"];
function showTab(name) {
  for (const tab of TABS) {
    const chosen = tab === name;
    $(`tab-${tab}`).ariaSelected = String(chosen);
    $(`tab-${tab}`).tabIndex = chosen ? 0 : -1;
    $(tab).hidden = !chosen;
  }
  document.querySelector("main").scrollTop = 0;
}
for (const tab of TABS) {
  $(`tab-${tab}`).addEventListener("click", () => showTab(tab));
  $(`tab-${tab}`).addEventListener("keydown", ({ key }) => {
    if (key !== "ArrowLeft" && key !== "ArrowRight") return;
    const other = TABS.find((name) => name !== tab);
    showTab(other);
    $(`tab-${other}`).focus();
  });
}
// No element has that name, or the page would scroll to it.
showTab(location.hash === "#open-timers" ? "timers" : "sheep");
await listen("tab", ({ payload }) => showTab(payload));

// ---- Settings ----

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
  // The colours that belong to what it is wearing.
  usual = () => outfitOf(settings.outfit)?.look || { coat: "classic", fur: "", skin: "" },
  look = () => ({ coat: settings.coat, fur: settings.fur, skin: settings.skin }),
  ready = Object.entries(COATS).map(([coat, { label }]) => ({ label, look: { coat, fur: "", skin: "" } }));
let choices = [],
  drawPlain = () => {};

function showColours() {
  const coat = coatOf(settings.coat, settings);
  for (const part of OWN) {
    $(part).value = coat[part].toLowerCase();
    $(`${part}-code`).textContent = coat[part].toUpperCase();
  }
  for (const choice of choices) choice.input.checked = same(choice.look, settings);
  $("keep").disabled = choices.some((choice) => choice.input.checked) || settings.saved.length >= MOST_SAVED;
  $("reset").disabled = same(usual(), settings);
  drawPlain();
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
// ---- Dressing up ----

// An outfit brings colours of its own. Those worn before are kept in `plain` for when it is taken off.
function wear(outfit) {
  if (!settings.outfit) settings.plain = look();
  Object.assign(settings, outfit ? outfitOf(outfit).look : settings.plain, { outfit });
  showColours();
  save();
}
function listOutfits() {
  const boxes = [["", { name: "いつもの" }], ...allOutfits()].map(([id, outfit]) => {
    const box = document.createElement("div"),
      name = document.createElement("label"),
      input = Object.assign(document.createElement("input"), { type: "radio", name: "outfit", checked: id === settings.outfit }),
      picture = Object.assign(document.createElement("canvas"), { width: 168, height: 192 }),
      c = picture.getContext("2d"),
      draw = () => {
        const { coat, ...own } = outfit.look || (settings.outfit ? settings.plain : look());
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, picture.width, picture.height);
        // A tall hat has to fit in as well.
        const scale = 155 / (60 + topOf(id));
        c.setTransform(scale, 0, 0, scale, 84, 172);
        drawSheep(c, MOVES.idle.pose(0), { coat: coatOf(coat, own), outfit: id });
      };
    draw();
    // Its own colours can change while the page is open.
    if (!id) drawPlain = draw;
    input.addEventListener("change", () => wear(id));
    name.append(input, picture, outfit.name);
    box.append(name);
    if (outfit.id) {
      // Only shown on the one that it wears. The user still has the file and can add it again.
      const remove = Object.assign(document.createElement("button"), { type: "button", textContent: "×", title: "このキャラを削除", ariaLabel: `${outfit.name}を削除` });
      remove.addEventListener("click", () => removeCharacter(id, outfit));
      box.append(remove);
    }
    return box;
  });
  $("outfits").replaceChildren(...boxes);
}

// ---- The party ----

// Who walks behind it: coats and outfits by their names. When one leaves, those after it move up.
function listParty() {
  $("loose").disabled = !settings.party.length;
  const all = [["", "なし"], ...Object.entries(COATS).map(([id, { label }]) => [id, label]), ...allOutfits().map(([id, { name }]) => [id, name])];
  $("party").replaceChildren(
    ...Array.from({ length: MOST_BEHIND }, (_, i) => {
      const label = document.createElement("label"),
        select = Object.assign(document.createElement("select"), { disabled: i > settings.party.length });
      select.append(...all.map(([id, name]) => new Option(name, id)));
      select.value = settings.party[i] || "";
      select.addEventListener("change", () => {
        settings.party[i] = select.value;
        settings.party = settings.party.filter(Boolean);
        listParty();
        $("party").querySelectorAll("select")[i].focus();
        save();
      });
      label.append(`${i + 2} 番目`, select);
      return label;
    }),
  );
}
// Without those whose files are gone.
function checkParty() {
  const left = settings.party.filter((id) => COATS[id] || outfitOf(id));
  if (left.length < settings.party.length) {
    settings.party = left;
    save();
  }
  listParty();
}

// ---- Characters from files ----

const noteCharacter = (text, wrong = false) => {
  $("character-note").textContent = text;
  $("character-note").classList.toggle("wrong", wrong);
};
async function loadCharacters() {
  setCharacters(readCharacters(await invoke("get_characters")));
}
async function removeCharacter(name, { id, name: label }) {
  try {
    await invoke("remove_character", { id });
    await loadCharacters();
    checkParty();
    wear("");
    listOutfits();
    $("outfits").querySelector("input").focus();
    noteCharacter(`「${label}」を削除しました。`);
  } catch (error) {
    noteCharacter(`削除できませんでした: ${error}`, true);
  }
}
async function addCharacters(files) {
  const added = [],
    wrong = [];
  for (const file of files)
    try {
      // Anything might have been dropped here, so a film is not even read.
      if (file.size > 256 * 1024) throw new Error("ファイルが大きすぎます");
      const text = await file.text(),
        character = readCharacter(text);
      await invoke("add_character", { id: character.id, text });
      added.push(character);
    } catch (error) {
      wrong.push(`「${file.name}」を追加できませんでした: ${error.message || error}`);
    }
  if (added.length) {
    await loadCharacters();
    listParty();
    // It puts on what has just come.
    wear(nameOf(added.at(-1)));
    listOutfits();
  }
  noteCharacter([...(added.length ? [`${added.map(({ name }) => `「${name}」`).join("")}を追加しました。`] : []), ...wrong].join("\n"), !!wrong.length);
}
$("add-character").addEventListener("click", () => $("character-file").click());
$("character-file").addEventListener("change", async () => {
  await addCharacters([...$("character-file").files]);
  // Or the same file could not be chosen again.
  $("character-file").value = "";
});
let over = 0;
const hasFiles = (event) => event.dataTransfer?.types.includes("Files"),
  showDrop = (on) => ($("drop").hidden = !on);
addEventListener("dragenter", (event) => {
  if (!hasFiles(event)) return;
  over++;
  showDrop(true);
});
addEventListener("dragleave", (event) => {
  if (hasFiles(event) && --over <= 0) showDrop((over = 0));
});
// Without this the page would go away and show the file instead.
addEventListener("dragover", (event) => {
  event.preventDefault();
  event.dataTransfer.dropEffect = hasFiles(event) ? "copy" : "none";
});
addEventListener("drop", (event) => {
  event.preventDefault();
  showDrop((over = 0));
  if (!event.dataTransfer.files.length) return;
  showTab("sheep");
  addCharacters([...event.dataTransfer.files]);
});
try {
  await loadCharacters();
  // Its file is gone.
  if (settings.outfit && !outfitOf(settings.outfit)) wear("");
  checkParty();
} catch (error) {
  listParty();
  noteCharacter(`追加したキャラを読めませんでした: ${error}`, true);
}
listOutfits();
showColours();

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
$("reset").addEventListener("click", () => {
  Object.assign(settings, usual());
  showColours();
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
for (const id of ["border", "loose"]) {
  $(id).checked = settings[id];
  $(id).addEventListener("change", () => {
    settings[id] = $(id).checked;
    save();
  });
}
function switchOf(name) {
  const box = Object.assign(document.createElement("input"), { type: "checkbox", name, checked: !settings.off.includes(name) });
  box.addEventListener("change", () => {
    settings.off = settings.off.filter((other) => other !== name);
    if (!box.checked) settings.off.push(name);
    save();
  });
  return box;
}
// What it does on a stroll, in one row below the switch of the stroll itself.
function pastimes(stroll) {
  const row = Object.assign(document.createElement("fieldset"), { className: "pastimes", disabled: !stroll.checked });
  row.append(Object.assign(document.createElement("legend"), { textContent: "お散歩中にすること" }));
  for (const [name, text] of Object.entries(ON_STROLL)) {
    const label = document.createElement("label");
    label.append(switchOf(`stroll:${name}`), text);
    row.append(label);
  }
  stroll.addEventListener("change", () => (row.disabled = !stroll.checked));
  return row;
}
for (const [title, actions] of Object.entries(ACTIONS)) {
  const group = document.createElement("fieldset"),
    legend = Object.assign(document.createElement("legend"), { textContent: title });
  group.append(legend);
  for (const [name, [label, hint]] of Object.entries(actions)) {
    const row = Object.assign(document.createElement("label"), { className: "check" }),
      box = switchOf(name),
      text = document.createElement("span");
    text.append(label);
    if (hint) text.append(Object.assign(document.createElement("small"), { textContent: hint }));
    row.append(box, text);
    group.append(row);
    if (name === "stroll") group.append(pastimes(box));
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
    effects.event(button.dataset.do, landmarks(pose, settings.outfit));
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
  drawSheep(g, pose, { coat: coatOf(settings.coat, settings), outfit: settings.outfit, border: settings.border, pixel: 1 / unit });
  const at = landmarks(pose, settings.outfit);
  effects.step(dt, move, at);
  effects.draw(g, move, at);
}
requestAnimationFrame(frame);
