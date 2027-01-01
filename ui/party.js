// The window of one of those that walk behind the first sheep. What to show comes from overlay.js,
// and the window itself is moved from there too.
import { readCharacters } from "./character.js";
import { coatOf } from "./coats.js";
import { outfitOf, setCharacters } from "./outfits.js";
import { Sprites } from "./sprites.js";

const { invoke } = window.__TAURI__.core,
  { listen } = window.__TAURI__.event,
  place = Number(location.hash.slice(1)) - 1, // in the line
  stage = document.getElementById("stage"),
  g = stage.getContext("2d"),
  sprites = new Sprites(),
  // Where in the window the feet are, as in party.rs.
  FEET = { x: 0.5, y: 0.82 };

let settings = await invoke("get_settings"),
  look = null, // how it is dressed
  from = "", // and what that was made from
  size = 0, // of the pictures that are kept
  shown = "",
  last = null;
function dress() {
  const name = settings.party[place] || "",
    outfit = outfitOf(name),
    { coat, ...own } = outfit?.look || { coat: name };
  look = { coat: coatOf(coat, own), outfit: outfit && name, border: settings.border };
  const now = JSON.stringify([look, outfit]);
  if (now !== from) {
    from = now;
    sprites.clear();
    shown = "";
  }
  if (last) draw(last);
}
const load = () => invoke("get_characters").then((texts) => setCharacters(readCharacters(texts)), console.error).then(dress);

function draw(one) {
  last = one;
  stage.style.opacity = one.veiled ? 0.25 : 1;
  const dpr = devicePixelRatio,
    [w, h] = [Math.round(innerWidth * dpr), Math.round(innerHeight * dpr)],
    unit = settings.size * dpr,
    key = Sprites.key(one),
    what = `${key} ${unit} ${w} ${h}`;
  // Nothing has changed that could be seen.
  if (what === shown) return;
  shown = what;
  // Those of another size are of no use any more.
  if (unit !== size) sprites.clear();
  size = unit;
  if (stage.width !== w || stage.height !== h) Object.assign(stage, { width: w, height: h });
  g.clearRect(0, 0, w, h);
  sprites.draw(g, w * FEET.x, h * FEET.y, key, unit, look);
}

await load();
await listen("characters", load);
await listen("settings", ({ payload }) => {
  settings = payload;
  dress();
});
new BroadcastChannel("party").onmessage = ({ data }) => data[place] && draw(data[place]);
