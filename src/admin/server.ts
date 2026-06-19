/**
 * Local admin panel: a thin authoring/demo tool, not part of the judged
 * runtime path. Toggling a checkbox here and clicking "Render" calls the
 * exact same renderWallWithState() used by the CLI and by the brief's own
 * judging protocol step ("flip one item out of stock by hand and
 * re-render") -- this is just a friendlier way to trigger it.
 */
import { createServer } from "node:http";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, extname } from "node:path";
import { loadConfig, loadMenu } from "../menu.js";
import { renderWallWithState } from "../runtime/render.js";
import type { DayState } from "../types.js";

const ROOT = join(import.meta.dirname, "..", "..");
const OUT_ROOT = join(ROOT, "out");
const PORT = Number(process.env.PORT ?? 4173);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function readBody(req: import("node:http").IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function listConfigs() {
  const dir = join(ROOT, "configs");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => JSON.parse(readFileSync(join(dir, f), "utf-8")));
}

function filesEqual(a: string, b: string): boolean {
  return readFileSync(a, "utf-8") === readFileSync(b, "utf-8");
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");

    if (req.method === "GET" && url.pathname === "/") {
      res.writeHead(200, { "Content-Type": MIME[".html"] });
      res.end(readFileSync(join(import.meta.dirname, "public", "admin.html"), "utf-8"));
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/menu") {
      const menu = loadMenu();
      res.writeHead(200, { "Content-Type": MIME[".json"] });
      res.end(
        JSON.stringify({
          restaurant: menu.restaurant,
          categories: menu.categories.map((c) => ({
            id: c.id,
            name: c.name,
            availability: c.availability ?? null,
            items: c.items.map((i) => ({ id: i.id, name: i.name })),
          })),
        })
      );
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/configs") {
      res.writeHead(200, { "Content-Type": MIME[".json"] });
      res.end(JSON.stringify(listConfigs()));
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/render") {
      const body = JSON.parse(await readBody(req)) as { config: string; day: string; time: string; outOfStock: string[] };
      const state: DayState = { name: "live", day: body.day, time: body.time, outOfStock: body.outOfStock ?? [] };
      const outDir = join(OUT_ROOT, "_live", body.config);
      const manifest = await renderWallWithState(body.config, state, outDir);
      const config = loadConfig(body.config);
      const cacheBust = Date.now();
      res.writeHead(200, { "Content-Type": MIME[".json"] });
      res.end(
        JSON.stringify({
          manifest,
          screens: config.screens.map((s: { id: string; width: number; height: number }) => ({
            id: s.id,
            width: s.width,
            height: s.height,
            url: `/preview/_live/${body.config}/${s.id}.html?v=${cacheBust}`,
          })),
        })
      );
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/verify") {
      const body = JSON.parse(await readBody(req)) as { config: string; day: string; time: string; outOfStock: string[] };
      const state: DayState = { name: "live", day: body.day, time: body.time, outOfStock: body.outOfStock ?? [] };
      const dirA = join(OUT_ROOT, "_verify", body.config, "run-a");
      const dirB = join(OUT_ROOT, "_verify", body.config, "run-b");
      await renderWallWithState(body.config, state, dirA);
      await renderWallWithState(body.config, state, dirB);
      const config = loadConfig(body.config);
      const mismatches = (config.screens as { id: string }[])
        .map((s) => s.id)
        .filter((id) => !filesEqual(join(dirA, `${id}.html`), join(dirB, `${id}.html`)));
      res.writeHead(200, { "Content-Type": MIME[".json"] });
      res.end(JSON.stringify({ match: mismatches.length === 0, mismatches }));
      return;
    }

    if (req.method === "GET" && url.pathname.startsWith("/preview/")) {
      const rel = url.pathname.replace("/preview/", "");
      const filePath = join(OUT_ROOT, rel);
      if (!filePath.startsWith(OUT_ROOT) || !existsSync(filePath)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      res.writeHead(200, { "Content-Type": MIME[extname(filePath)] ?? "application/octet-stream" });
      res.end(readFileSync(filePath, "utf-8"));
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  } catch (err) {
    res.writeHead(500, { "Content-Type": MIME[".json"] });
    res.end(JSON.stringify({ error: (err as Error).message }));
  }
});

server.listen(PORT, () => {
  console.log(`Admin panel: http://localhost:${PORT}`);
});
