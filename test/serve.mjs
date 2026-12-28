// A small web server for looking at the pages in a browser: node test/serve.mjs, then open /test/moves.html
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = normalize(join(fileURLToPath(import.meta.url), "..", "..")),
  types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".png": "image/png" };
createServer(async (request, response) => {
  try {
    const path = normalize(join(root, decodeURIComponent(new URL(request.url, "http://x").pathname)));
    if (!path.startsWith(root + (root.endsWith(sep) ? "" : sep))) throw new Error("outside");
    const body = await readFile(path);
    response.writeHead(200, { "content-type": `${types[extname(path)] || "text/plain"}; charset=utf-8` }).end(body);
  } catch {
    response.writeHead(404).end("Not found");
  }
}).listen(5178, "127.0.0.1", () => console.log("http://127.0.0.1:5178/test/moves.html"));
