import { createRequire } from "node:module";
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync } from "node:fs";

const { chromium } = createRequire("/usr/lib/node_modules/")("playwright");
const [width, height, tag, ...plan] = process.argv.slice(2);
const types: Record<string, string> = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", glb: "model/gltf-binary", woff2: "font/woff2" };
const server = createServer((q, r) => {
  const file = `dist/${q.url === "/" ? "index.html" : q.url?.slice(1)}`;
  if (!existsSync(file)) return void r.writeHead(404).end();
  r.writeHead(200, { "content-type": types[file.split(".").pop() ?? ""] ?? "text/plain" }).end(readFileSync(file));
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const address = server.address();
const port = typeof address === "object" ? address?.port : 0;
const browser = await chromium.launch({ args: ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) } });
page.on("console", (m: { type(): string; text(): string }) => m.type() === "error" && console.log(m.text()));
page.on("pageerror", (e: Error) => console.log("ERR", e.message));
await page.addInitScript(() => {
  let now = 0;
  let queue: FrameRequestCallback[] = [];
  Object.assign(window, { __step: (ms: number) => { now += ms; const run = queue; queue = []; for (const f of run) f(now); } });
  window.requestAnimationFrame = (f) => queue.push(f);
  performance.now = () => now;
});
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForSelector("html[data-ready]", { timeout: 60000 });
mkdirSync("shots", { recursive: true });
for (const item of plan) {
  const [section, button, ...times] = item.split(":");
  await page.evaluate((i: string) => document.getElementById(i)?.scrollIntoView(), section);
  await page.waitForTimeout(300);
  await page.click(`#${section} button[data-${section === "setup" ? "step" : "fault"}=${button}]`);
  let at = 0;
  for (const t of times) {
    while (at < Number(t)) {
      await page.evaluate(() => (window as unknown as { __step: (ms: number) => void }).__step(50));
      at += 50;
    }
    await page.screenshot({ path: `shots/${tag}-${section}-${button}-${t}.png`, timeout: 60000 });
  }
}
await browser.close();
server.close();
