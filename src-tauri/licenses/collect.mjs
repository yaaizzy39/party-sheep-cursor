// Writes THIRD-PARTY-LICENSES.txt, which the installer puts next to the program.
// With --check it only tells whether that file still matches Cargo.lock.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const out = join(here, "THIRD-PARTY-LICENSES.txt");
const run = (program, ...args) => execFileSync(program, args, { cwd: root, encoding: "utf8", maxBuffer: 1e9, stdio: ["ignore", "pipe", "inherit"] });
const read = (path) => {
  const text = readFileSync(path, "utf8").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
  if (!text) throw new Error(`${path} is empty`);
  return text;
};

// Crates that come without a license file, and where its text is instead.
const elsewhere = {
  "alloc-stdlib": () => read(join(here, "alloc-stdlib.txt")),
  "webview2-com": () => read(join(here, "webview2-com.txt")),
  "webview2-com-sys": () => read(join(here, "webview2-com.txt")),
  // The Mozilla Public License 2.0, the same for all.
  selectors: () => texts(crates.find((crate) => crate.name === "cssparser"))[0],
};

/** What ends up in the program: neither build tools nor macros. */
function shipped() {
  const data = JSON.parse(run("cargo", "metadata", "--locked", "--format-version", "1", "--filter-platform", "x86_64-pc-windows-msvc"));
  const packages = new Map(data.packages.map((p) => [p.id, p]));
  const nodes = new Map(data.resolve.nodes.map((n) => [n.id, n]));
  const found = new Set();
  const visit = (id) => {
    if (found.has(id) || packages.get(id).targets.some((t) => t.kind.includes("proc-macro"))) return;
    found.add(id);
    for (const dep of nodes.get(id).deps) if (dep.dep_kinds.some((k) => k.kind === null)) visit(dep.pkg);
  };
  visit(data.resolve.root);
  found.delete(data.resolve.root);
  return [...found].map((id) => packages.get(id)).sort((a, b) => (a.name + a.version < b.name + b.version ? -1 : 1));
}

function texts(crate) {
  const folder = dirname(crate.manifest_path);
  const files = readdirSync(folder, { withFileTypes: true })
    .filter((f) => f.isFile() && /^(licen[sc]e|copying|copyright|notice|unlicense)/i.test(f.name))
    .map((f) => read(join(folder, f.name)));
  if (files.length) return files;
  if (elsewhere[crate.name]) return [elsewhere[crate.name]()];
  throw new Error(`${crate.name} ${crate.version} (${crate.license}) has no license file: add its text to "elsewhere"`);
}

const crates = shipped();
const rust = read(join(root, "rust-toolchain.toml")).match(/channel = "(.+)"/)[1];
const list = [
  `Rust standard library ${rust} (MIT OR Apache-2.0)`,
  "Microsoft Edge WebView2 loader (BSD-3-Clause)",
  "NSIS, in the installer (Zlib and others) https://nsis.sourceforge.io",
  "nsis_tauri_utils, in the installer (MIT OR Apache-2.0) https://github.com/tauri-apps/nsis-tauri-utils",
  ...crates.map((c) => `${c.name} ${c.version} (${c.license}) https://crates.io/crates/${c.name}/${c.version}`),
].join("\n");

if (process.argv.includes("--check")) {
  if (!existsSync(out) || !read(out).includes(`\n${list}\n`)) {
    console.error("THIRD-PARTY-LICENSES.txt is out of date: npm run licenses");
    process.exit(1);
  }
  console.log(`${crates.length} crates, up to date`);
  process.exit();
}

const standard = join(run("rustc", "--print", "sysroot").trim(), "share/doc/rust/COPYRIGHT-library.html");
if (!existsSync(standard)) throw new Error("the Rust documentation is needed: rustup component add rust-docs");
const signs = { lt: "<", gt: ">", quot: '"', amp: "&", nbsp: " " };
const plain = read(standard)
  .replace(/<(style|head)[^]*?<\/\1>/g, "")
  .replace(/<[^>]*>/g, "")
  .replace(/&(?:#(\d+)|(\w+));/g, (all, code, name) => (code ? String.fromCodePoint(code) : (signs[name] ?? all)))
  .replace(/[ \t]+$/gm, "")
  .replace(/\n{3,}/g, "\n\n")
  .trim();

// The same text is often used by many.
const users = new Map();
const add = (text, name) => users.set(text, [...(users.get(text) ?? []), name]);
for (const crate of crates) for (const text of new Set(texts(crate))) add(text, `${crate.name} ${crate.version}`);
add(read(join(here, "webview2-loader.txt")), "Microsoft Edge WebView2 loader");
add(read(join(here, "nsis.txt")), "NSIS");
add(read(join(here, "nsis-tauri-utils.txt")), "nsis_tauri_utils");
add(plain, `Rust standard library ${rust}`);

const line = "=".repeat(78);
writeFileSync(
  out,
  `Party Sheep Cursor - third-party software

This program contains the software listed below, under the licenses that follow.
Where a license leaves a choice, all of its texts are given.
The source code of each crate, including those under the Mozilla Public License
2.0, can be had unchanged at the address next to it.
These licenses do not cover Party Sheep Cursor itself or the design of the sheep.

${list}

${[...users].map(([text, names]) => `${line}\n${names.join(", ")}\n${line}\n\n${text}\n`).join("\n")}`,
);
console.log(`${crates.length} crates, ${users.size} texts`);
