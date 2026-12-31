import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { readCharacter, readCharacters } from "../ui/character.js";
import { allOutfits, outfitOf, setCharacters } from "../ui/outfits.js";

const base = { format: "party-sheep-character", version: 1, id: "me", name: "ぼく", parts: [] },
  read = (changes) => readCharacter(JSON.stringify({ ...base, ...changes })),
  ball = { type: "shape", on: "head", color: "#112233", balls: [[0, 0, 0, 5]] };

test("reads every character that comes with the source", () => {
  const folder = new URL("../characters/", import.meta.url);
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".sheep"))) assert.ok(readCharacter(readFileSync(new URL(file, folder), "utf8")).name);
});
test("fills in what may be left out", () => {
  const c = read({ parts: [{ type: "tunic", color: "#112233" }, ball] });
  assert.deepEqual(c.look, { coat: "classic", fur: "", skin: "" });
  assert.equal(c.tunic.hem, "plain");
  assert.equal(c.pieces.length, 1);
});
test("takes over nothing that it does not know", () => {
  const c = read({ evil: "<script>", parts: [{ ...ball, onclick: "x" }] });
  assert.ok(!JSON.stringify(c).match(/script|onclick/));
});
test("turns down what cannot be drawn", () => {
  for (const wrong of [
    { format: "x" }, { version: 2 }, { id: "../up" }, { id: "" }, { name: " " }, { name: "あ".repeat(21) },
    { parts: null }, { parts: [null] }, { parts: [{ type: "constructor" }] }, { parts: Array(41).fill(ball) },
    { colors: { fur: "red" } }, { colors: { fur: "#11223344" } }, { colors: { ear: "url(x)" } },
    { parts: [{ ...ball, on: "sky" }] }, { parts: [{ ...ball, on: "body", neck: 1 }] }, { parts: [{ ...ball, on: "head", neck: true }] }, { parts: [{ ...ball, balls: [[0, 0, 0, 1e9]] }] }, { parts: [{ ...ball, balls: [[0, 0, null, 5]] }] },
    { parts: Array(6).fill({ ...ball, balls: Array(24).fill([0, 0, 0, 5]) }) },
    { parts: [{ type: "glasses", frame: "#112233" }, { type: "glasses", frame: "#112233" }] },
    { parts: [{ type: "plate", on: "body", z: 1, color: "#112233", points: [[0, 0], [1, 1]] }] },
  ]) assert.throws(() => read(wrong), Error, JSON.stringify(wrong).slice(0, 80));
  assert.throws(() => readCharacter("not json"), /読めません/);
  assert.throws(() => readCharacter(" ".repeat(70000)), /大きすぎ/);
});
test("one bad file does not spoil the others, and the app's own outfits stay", () => {
  setCharacters(readCharacters(["{", JSON.stringify({ ...base, id: "carpenter" })]));
  assert.equal(outfitOf("+carpenter").name, "ぼく");
  assert.equal(outfitOf("carpenter").name, "大工さん");
  setCharacters([]);
  assert.equal(allOutfits().length, 1);
});
