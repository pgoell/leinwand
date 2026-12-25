/**
 * Measures a deck of 200 slides in headless Chromium: the time to open it, and
 * the frames of a drag. Prints the numbers and exits with 1 if a target of
 * docs/plan.md is missed. Run it with `mise run speed`.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { chromium, type Page } from "playwright";
import { serve } from "../../src/server/index.ts";

const SLIDES = 200;
const BLOCKS_PER_SLIDE = 23;
const OPEN_MS = 1000;
const FRAME_MS = 1000 / 60;
const DROPPED_MS = FRAME_MS * 1.5;
const MOVES = 360;
const MOVE_EVERY_MS = 1000 / 120;

const data = await mkdtemp(`${tmpdir()}/leinwand-speed-`);
const server = serve({ port: 0, data });
await server.ready;
const browser = await chromium.launch();
const url = `http://localhost:${server.port}/?slides=${SLIDES}&blocks=${BLOCKS_PER_SLIDE}`;

async function opened() {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.goto(url);
  await page.waitForFunction(() => performance.getEntriesByName("leinwand:painted").length > 0);
  const ms = await page.evaluate(
    () => performance.getEntriesByName("leinwand:painted")[0]?.startTime ?? Number.NaN,
  );
  const blocks = await page.locator("[data-block]").count();
  return { page, ms, blocks };
}

async function zoomIn(page: Page) {
  await page.click('[data-slide="s2"]');
  await page.waitForSelector('[data-slide="s2"].open');
  await page.waitForFunction(() => !document.querySelector(".world.flying"));
}

async function drag(page: Page) {
  const rect = await page.locator('[data-block="s2b2"]').boundingBox();
  if (!rect) throw new Error("No block to drag");
  const from = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };

  const client = await page.context().newCDPSession(page);
  await client.send("Performance.enable");
  const work = async () => {
    const { metrics } = await client.send("Performance.getMetrics");
    const of = (name: string) => metrics.find((metric) => metric.name === name)?.value ?? 0;
    return of("ScriptDuration") + of("LayoutDuration") + of("RecalcStyleDuration");
  };

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.evaluate(() => {
    const times: number[] = [];
    Object.assign(window, { frameTimes: times });
    const tick = (now: number) => {
      times.push(now);
      if ((window as unknown as { frameTimes?: number[] }).frameTimes === times)
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const before = await work();
  const start = performance.now();
  for (let move = 1; move <= MOVES; move++) {
    const angle = (move / MOVES) * Math.PI * 4;
    await page.mouse.move(from.x + Math.sin(angle) * 300, from.y + Math.sin(angle * 2) * 120);
    await Bun.sleep(Math.max(start + move * MOVE_EVERY_MS - performance.now(), 0));
  }
  const after = await work();
  const times = await page.evaluate(() => {
    const all = (window as unknown as { frameTimes: number[] }).frameTimes;
    Object.assign(window, { frameTimes: undefined });
    return all;
  });
  await page.mouse.up();
  const gaps = times.slice(1).map((time, index) => time - (times[index] ?? time));
  return { gaps, workPerFrame: ((after - before) * 1000) / gaps.length };
}

const { page, ms, blocks } = await opened();
console.log(`deck: ${SLIDES} slides, ${blocks} blocks`);
console.log(
  `open: ${ms.toFixed(0)} ms from navigation to first paint of the slides (target under ${OPEN_MS})`,
);

await zoomIn(page);
let dropped = 0;
for (const when of ["right after the zoom", "after that"]) {
  const { gaps, workPerFrame } = await drag(page);
  const sorted = [...gaps].sort((a, b) => a - b);
  const late = gaps.flatMap((gap, index) => (gap > DROPPED_MS ? [index] : []));
  const at = (share: number) =>
    sorted[Math.min(Math.floor(sorted.length * share), sorted.length - 1)] ?? 0;
  dropped += late.length;
  console.log(
    `drag ${when}: ${gaps.length} frames, median ${at(0.5).toFixed(1)} ms, ` +
      `99th percentile ${at(0.99).toFixed(1)} ms, longest ${at(1).toFixed(1)} ms, ` +
      `dropped at 60 per second: ${late.length}${late.length ? ` (frame ${late.join(", ")})` : ""}, ` +
      `${workPerFrame.toFixed(2)} ms of script, style and layout per frame ` +
      `(a frame at 120 per second has ${(1000 / 120).toFixed(1)} ms)`,
  );
}

await browser.close();
await server.stop();
await rm(data, { recursive: true, force: true });
process.exit(ms < OPEN_MS && dropped === 0 ? 0 : 1);
