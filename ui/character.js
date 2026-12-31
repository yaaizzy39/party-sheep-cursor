// Reads a character file (.sheep): JSON that holds shapes and colours, never a program.
// characters/README.md tells how to write one. Whatever comes out of here is safe to draw.
const FORMAT = "party-sheep-character",
  VERSION = 1,
  FAR = 60, // from the middle of the head or the body, in the sheep's units
  MOST = { text: 64 * 1024, parts: 40, balls: 24, allBalls: 120, points: 64 };

const isObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
function check(fine, what) {
  if (!fine) throw new Error(what);
}
function object(value, where) {
  check(isObject(value), `${where} の書き方が違います`);
  return value;
}
function number(value, where, low, high) {
  check(typeof value === "number" && value >= low && value <= high, `${where} は ${low}〜${high} の数にしてください`);
  return value;
}
// Without `usual` a colour has to be there.
function colour(value, where, usual) {
  if (value === undefined && usual !== undefined) return usual;
  check(typeof value === "string" && /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.test(value), `${where} は "#rrggbb" の形の色にしてください`);
  return value;
}
// Wool and body are shown in colour pickers, which know nothing of transparency.
function solidColour(value, where) {
  if (value === undefined) return "";
  check(typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value), `${where} は "#rrggbb" の形の色にしてください`);
  return value;
}
function list(value, where, low, high) {
  check(Array.isArray(value) && value.length >= low && value.length <= high, `${where} は ${low}〜${high} 個にしてください`);
  return value;
}
function choice(value, where, all) {
  check(all.includes(value), `${where} は ${all.join("、")} のどれかにしてください`);
  return value;
}
const pair = (value, where) => {
    const { color, line } = object(value, where);
    return { color: colour(color, `${where}.color`), line: colour(line, `${where}.line`, "#151216") };
  },
  place = (on, where) => choice(on, `${where}.on`, ["head", "body"]),
  // Whether it goes round the neck.
  neck = ({ on, neck = false }, where) => {
    check(typeof neck === "boolean", `${where}.neck は true か false にしてください`);
    check(!neck || on === "body", `${where}.neck は on が "body" の部品だけに使えます`);
    return neck;
  },
  edge = (line, where) => (line === "none" ? line : colour(line, `${where}.line`, "") || undefined);

const PARTS = {
  tunic: (part, where) => ({
    ...pair(part, where),
    hem: choice(part.hem ?? "plain", `${where}.hem`, ["plain", "ragged"]),
    length: number(part.length ?? 0, `${where}.length`, -4, 8),
    sleeves: choice(part.sleeves ?? "none", `${where}.sleeves`, ["none", "short", "long"]),
    cuff: part.cuff && pair(part.cuff, `${where}.cuff`),
    belt: part.belt && pair(part.belt, `${where}.belt`),
    buckle: part.buckle && pair(part.buckle, `${where}.buckle`),
  }),
  glasses: (part, where) => ({
    frame: colour(part.frame, `${where}.frame`),
    lens: colour(part.lens, `${where}.lens`, "#FFFFFF22"),
    shine: colour(part.shine, `${where}.shine`, "#FFFFFF4D"),
    size: number(part.size ?? 1, `${where}.size`, 0.6, 1.3),
  }),
  shape: (part, where) => ({
    type: "shape",
    on: place(part.on, where),
    neck: neck(part, where),
    color: colour(part.color, `${where}.color`),
    line: edge(part.line, where),
    balls: list(part.balls, `${where}.balls`, 1, MOST.balls).map((ball, i) => {
      const at = `${where}.balls[${i}]`;
      check(Array.isArray(ball) && (ball.length === 4 || ball.length === 6), `${at} は [x, y, z, 半径] か [x, y, z, 横, 縦, 奥行き] にしてください`);
      return ball.map((n, k) => (k < 3 ? number(n, at, -FAR, FAR) : number(n, at, 0.3, 40)));
    }),
  }),
  plate: (part, where) => ({
    type: "plate",
    on: place(part.on, where),
    color: colour(part.color, `${where}.color`),
    line: edge(part.line, where),
    z: number(part.z, `${where}.z`, -FAR, FAR),
    points: list(part.points, `${where}.points`, 3, MOST.points).map((point, i) => {
      const at = `${where}.points[${i}]`;
      check(Array.isArray(point) && point.length === 2, `${at} は [x, y] にしてください`);
      return point.map((n) => number(n, at, -FAR, FAR));
    }),
  }),
};

// The character in the text of a file, in the form that outfits.js draws. Throws an Error with a message for the user.
export function readCharacter(text) {
  check(text.length <= MOST.text, "ファイルが大きすぎます");
  let file;
  try {
    file = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("キャラファイルとして読めません");
  }
  check(isObject(file) && file.format === FORMAT, "キャラファイルではありません");
  check(file.version === VERSION, "このアプリでは使えない版のファイルです。アプリを新しくしてください");
  check(typeof file.id === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(file.id), "id は半角の英小文字、数字、- で 40 文字までにしてください");
  const name = typeof file.name === "string" ? file.name.trim() : "";
  check(name && [...name].length <= 20, "name は 1〜20 文字にしてください");
  const colors = object(file.colors ?? {}, "colors"),
    coat = {},
    outfit = {
      id: file.id,
      name,
      look: { coat: "classic", fur: solidColour(colors.fur, "colors.fur"), skin: solidColour(colors.skin, "colors.skin") },
      coat,
      pieces: [],
    };
  for (const [key, to] of [["ear", "inner"], ["eye", "eye"], ["pupil", "pupil"]]) if (colors[key] !== undefined) coat[to] = colour(colors[key], `colors.${key}`);
  list(file.parts, "parts", 0, MOST.parts).forEach((part, i) => {
    const where = `parts[${i}]`,
      type = choice(object(part, where).type, `${where}.type`, Object.keys(PARTS)),
      made = PARTS[type](part, where);
    if (made.type) return outfit.pieces.push(made);
    check(!outfit[type], `${type} は 1 つだけにしてください`);
    outfit[type] = made;
  });
  check(outfit.pieces.reduce((sum, { balls }) => sum + (balls?.length || 0), 0) <= MOST.allBalls, `balls は全部で ${MOST.allBalls} 個までにしてください`);
  return outfit;
}
// Of the files that the app has kept, those that can be read.
export const readCharacters = (texts) =>
  texts.flatMap((text) => {
    try {
      return [readCharacter(text)];
    } catch (error) {
      console.error(error);
      return [];
    }
  });
