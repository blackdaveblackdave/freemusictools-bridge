/**
 * Serves one local page for the fictional example file.
 * Binds to loopback. There is no upload and no other file is read.
 */

import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "../src/bridge.js";
import { renderCatalog } from "./render.js";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
export const examplePath = join(root, "examples", "north-platform.freemusictools.json");

const headers = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
};

export function createDemoServer() {
  return createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    if (req.method !== "GET" || path !== "/") {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    try {
      const loaded = load(examplePath);
      res.writeHead(200, headers);
      res.end(renderCatalog(loaded));
    } catch (error) {
      console.error(error instanceof Error ? error.message : "Could not load the example file.");
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      res.end("Could not load the example file.");
    }
  });
}

const entry = process.argv[1] ? fileURLToPath(import.meta.url) === process.argv[1] : false;
if (entry) {
  const port = Number(process.env.PORT) || 4173;
  const server = createDemoServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`freemusictools demo at http://127.0.0.1:${port}`);
    console.log("File: examples/north-platform.freemusictools.json");
  });
}
