// Local static server for testing (not deployed). Applies the response headers from vercel.json so the
// site is tested under the production Content-Security-Policy. Usage: node tests/serve.mjs [port]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".csv": "text/csv; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain; charset=utf-8" };
const config = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8"));
const headersFor = (path) => Object.assign({}, ...config.headers.filter((h) => new RegExp(`^${h.source.replace("(.*)", ".*")}$`).test(path)).map((h) => Object.fromEntries(h.headers.map((x) => [x.key, x.value]))));
const port = Number(process.argv[2] || 8094);

createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const file = normalize(join(ROOT, p));
  if (!file.startsWith(ROOT) || /\/(tests|scripts|docs)\//.test(p)) { res.writeHead(404).end("Not found"); return; }
  if (p.startsWith("/api/")) { res.writeHead(200, { "Content-Type": "application/json", ...headersFor(p) }).end('{"configured":false,"model":null,"access_code_required":false}'); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", ...headersFor(p), "Cache-Control": "no-store" }).end(body);
  } catch {
    const page = await readFile(join(ROOT, "404.html")).catch(() => "Not found");
    res.writeHead(404, { "Content-Type": "text/html; charset=utf-8", ...headersFor(p) }).end(page);
  }
}).listen(port, "127.0.0.1", () => console.log(`Serving on http://127.0.0.1:${port}`));
