import type { Browser, Page } from "playwright";
import type { Session } from "../session/index.ts";

declare const leinwand: Session;

const PATIENCE_MS = 10_000;
/** The open slide alone, one screen pixel for each of its own, wherever the page's own camera is. */
const ONE_SLIDE = `
  .world, .slide.open { transform: none !important; }
  .slide.open { box-shadow: none; }
  .slide:not(.open) { display: none; }
`;

type Desk = { page: Promise<Page>; last: Promise<unknown> };
let browser: Promise<Browser> | undefined;
const desks = new Map<string, Desk>();

async function launch() {
  process.env.PLAYWRIGHT_BROWSERS_PATH ??= new URL("../../.browsers", import.meta.url).pathname;
  const { chromium } = await import("playwright");
  const started = await chromium.launch({
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  started.on("disconnected", () => {
    browser = undefined;
    desks.clear();
  });
  return started;
}

async function openPage(origin: string, deck: string) {
  browser ??= launch();
  browser.catch(() => {
    browser = undefined;
  });
  const page = await (await browser).newPage();
  page.setDefaultTimeout(PATIENCE_MS);
  await page.goto(`${origin}/?deck=${deck}&view`);
  await page.waitForFunction(() => "leinwand" in window);
  await page.addStyleTag({ content: ONE_SLIDE });
  return page;
}

/** The page on a deck. It stays open and follows the deck, so only the first picture waits for it. */
function deskFor(origin: string, deck: string) {
  const key = `${origin} ${deck}`;
  const known = desks.get(key);
  if (known) return known;
  const desk = { page: openPage(origin, deck), last: Promise.resolve() };
  desks.set(key, desk);
  const drop = () => desks.get(key) === desk && desks.delete(key);
  desk.page.then((page) => page.on("close", drop).on("crash", drop), drop);
  return desk;
}

async function draw(page: Page, slide: string, version: number) {
  await page.waitForFunction((wanted) => leinwand.deck().version >= wanted, version);
  const size = await page.evaluate((id) => {
    leinwand.open(id);
    return leinwand.deck().size;
  }, slide);
  await page.setViewportSize({ width: Math.ceil(size.w), height: Math.ceil(size.h) });
  const shown = page.locator(`.slide.open[data-slide="${slide}"]`);
  await shown.waitFor();
  await shown.evaluate(async (element) => {
    await document.fonts.ready;
    const pictures = [...element.querySelectorAll("img")];
    await Promise.all(pictures.map((picture) => picture.decode().catch(() => {})));
  });
  return new Blob([new Uint8Array(await page.screenshot())], { type: "image/png" });
}

/**
 * A PNG of one slide as a person sees it, drawn by a Chromium of the server's own.
 *
 * @param origin where this server is, such as `http://localhost:4640`
 * @param version the picture shows the deck at this version or a later one
 */
export async function shoot(
  origin: string,
  deck: string,
  slide: string,
  version: number,
): Promise<Blob> {
  const desk = deskFor(origin, deck);
  const shot = desk.last.then(async () => draw(await desk.page, slide, version));
  desk.last = shot.catch(() => {});
  return shot;
}

/** Closes the Chromium, if one was started. */
export async function closeCamera() {
  const running = await browser?.catch(() => undefined);
  await running?.close();
}
