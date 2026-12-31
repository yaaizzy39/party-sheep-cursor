// The tab of the settings page with the timers.
import { LONGEST_TEXT, MOST_TIMERS, USUAL_TEXT, clockOf, leftUntil, planOf } from "./timer.js";

const { invoke } = window.__TAURI__.core,
  { listen } = window.__TAURI__.event,
  $ = (id) => document.getElementById(id),
  make = (tag, more) => Object.assign(document.createElement(tag), more),
  HINT = "時間になると、シープくんが吹き出しで知らせます。ポインターでシープくんの上を通ると、吹き出しが閉じます。",
  FULL = `${MOST_TIMERS} 個までセットできます。使わないタイマーを削除してください。`;

let timers = [],
  editing = null, // the id of the timer that is in the form
  busy = false;

function note(wrong) {
  $("timer-note").textContent = wrong || (!editing && timers.length >= MOST_TIMERS ? FULL : HINT);
  $("timer-note").classList.toggle("wrong", !!wrong);
}

// ---- The list ----

async function change(name, args) {
  try {
    await invoke(name, args);
    note();
  } catch (error) {
    console.error(error);
    note("変更を保存できませんでした。");
    // The switches go back to how things are.
    list(timers);
  }
}

function rowOf(timer) {
  const { id, on, sound, text } = timer,
    row = make("li"),
    plan = planOf(timer),
    words = text || USUAL_TEXT,
    name = `${plan}「${words}」`,
    toggle = make("input", { type: "checkbox", checked: on, ariaLabel: name }),
    main = make("div", { className: on ? "" : "off" }),
    more = make("div", { className: "more" }),
    loud = make("label"),
    bell = make("input", { type: "checkbox", checked: sound, ariaLabel: `${name}の音` }),
    edit = make("button", { type: "button", textContent: "編集", ariaLabel: `${name}を編集` }),
    remove = make("button", { type: "button", textContent: "削除", ariaLabel: `${name}を削除` });
  toggle.setAttribute("role", "switch");
  toggle.addEventListener("change", () => change("put_timer", { timer: { ...timer, on: toggle.checked } }));
  bell.addEventListener("change", () => change("put_timer", { timer: { ...timer, sound: bell.checked } }));
  edit.addEventListener("click", () => fill(timer));
  remove.addEventListener("click", () => change("remove_timer", { id }));
  // The list is made anew with every change; by these names the focus finds its way back.
  Object.entries({ toggle, bell, edit, remove }).forEach(([part, control]) => (control.dataset.key = `${part} ${id}`));
  main.append(make("div", { className: "plan", textContent: plan }), make("div", { className: "words", textContent: words }));
  loud.append(bell, "音");
  more.append(make("span", { className: "next" }), loud, edit, remove);
  row.append(toggle, main, more);
  return row;
}

function countDown() {
  document.querySelectorAll("#timers-list .next").forEach((next, i) => {
    const { on, at } = timers[i];
    next.textContent = on ? `${clockOf(at)}・${leftUntil(at)}` : "オフ";
  });
}

function list(next) {
  const focused = document.activeElement?.dataset.key;
  timers = next;
  $("timers-list").replaceChildren(...timers.map(rowOf));
  countDown();
  $("no-timers").hidden = timers.length > 0;
  if (editing && !timers.some((timer) => timer.id === editing)) empty();
  $("set-timer").disabled = !editing && timers.length >= MOST_TIMERS;
  if (!$("timer-note").classList.contains("wrong")) note();
  if (!focused) return;
  const again = [...$("timers-list").querySelectorAll("[data-key]")].find((control) => control.dataset.key === focused);
  (again || $("tab-timers")).focus();
}

// ---- The form ----

function showRhythm() {
  $("rhythm").textContent = $("by-clock").checked ? "毎日" : `${$("minutes").value || "?"} 分ごと`;
}
// Puts a timer into the form to change it.
function fill(timer) {
  editing = timer.id;
  $(timer.kind === "clock" ? "by-clock" : "by-minutes").checked = true;
  $("minutes").value = timer.minutes;
  $("clock").value = timer.clock;
  $(timer.repeat ? "repeat" : "once").checked = true;
  $("sound").checked = timer.sound;
  $("words").value = timer.text;
  $("timer-title").textContent = "タイマーを編集";
  $("set-timer").textContent = "保存してオン";
  $("set-timer").disabled = false;
  $("no-edit").hidden = false;
  note();
  showRhythm();
  document.querySelector("main").scrollTop = 0;
  $(timer.kind === "clock" ? "clock" : "minutes").focus();
}
// Back to a new one. The time stays, as the next is often alike.
function empty() {
  editing = null;
  $("words").value = "";
  $("once").checked = $("sound").checked = true;
  $("timer-title").textContent = "新しいタイマー";
  $("set-timer").textContent = "セット";
  $("set-timer").disabled = timers.length >= MOST_TIMERS;
  $("no-edit").hidden = true;
}

$("words").maxLength = LONGEST_TEXT;
$("words").placeholder = `お知らせの言葉（空欄なら「${USUAL_TEXT}」）`;
$("clock").value = `${String((new Date().getHours() + 1) % 24).padStart(2, "0")}:00`;
for (const [radio, field] of [
  ["by-minutes", "minutes"],
  ["by-clock", "clock"],
])
  for (const event of ["focus", "input"])
    $(field).addEventListener(event, () => {
      $(radio).checked = true;
      showRhythm();
    });
$("timer").addEventListener("change", showRhythm);
$("no-edit").addEventListener("click", () => {
  empty();
  note();
});
$("timer").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (busy) return;
  const kind = $("by-clock").checked ? "clock" : "minutes",
    field = $(kind);
  if (!field.value || !field.checkValidity()) {
    note(kind === "clock" ? "時刻を入れてください。" : "1〜1440 の整数を入れてください。");
    return field.focus();
  }
  const old = timers.find((timer) => timer.id === editing),
    // The field that is not in use may hold anything.
    spare = (id, usual) => ($(id).value && $(id).checkValidity() ? $(id).value : usual),
    timer = {
      id: old?.id ?? 0,
      on: true,
      kind,
      minutes: Number(spare("minutes", old?.minutes ?? 5)),
      clock: spare("clock", old?.clock ?? "12:00"),
      repeat: $("repeat").checked,
      sound: $("sound").checked,
      text: $("words").value,
    };
  busy = true;
  try {
    await invoke("put_timer", { timer });
    empty();
    note();
  } catch (error) {
    console.error(error);
    note("セットできませんでした。");
  }
  busy = false;
});

note();
showRhythm();
await listen("timers", ({ payload }) => list(payload));
list(await invoke("get_timers"));
setInterval(countDown, 1000);
