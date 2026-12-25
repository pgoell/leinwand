import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, beforeAll } from "vitest";
import { serve } from "../../src/server/index.ts";

export type Box = { x: number; y: number; w: number; h: number };

/**
 * The running app and a Chromium of the project's own, for one test file.
 * `open` gives a fresh page on a fresh deck, with slide `s2` zoomed in unless
 * told otherwise.
 */
export function app() {
  let server: ReturnType<typeof serve>;
  let browser: Browser;
  let data: string;

  beforeAll(async () => {
    data = await mkdtemp(`${tmpdir()}/leinwand-`);
    server = serve({ port: 0, data });
    browser = await chromium.launch();
  });
  afterAll(async () => {
    await browser?.close();
    await server?.stop();
    await rm(data, { recursive: true, force: true });
  });

  return {
    url: (query = "") => `http://localhost:${server.port}/${query}`,
    /**
     * @param options `deck` names the deck; without it the page gets a deck of its own.
     */
    async open(
      options: { slide?: string | null; query?: string; deck?: string } = {},
    ): Promise<Page> {
      const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
      page.on("pageerror", (error) => {
        throw error;
      });
      await wire(page);
      const query = options.query ?? "";
      const deck = `deck=${options.deck ?? freshDeck()}`;
      await page.goto(`http://localhost:${server.port}/${query}${query ? "&" : "?"}${deck}`);
      await page.waitForSelector(".slide");
      const slide = options.slide === undefined ? "s2" : options.slide;
      if (slide !== null) {
        await page.click(`[data-slide="${slide}"]`);
        await page.waitForSelector(`[data-slide="${slide}"].open`);
        await settled(page);
      }
      return page;
    },
    /** What an agent does: one call to the server's `/agent/` routes for a deck. */
    async agent(deck: string, route: string, ask: Record<string, unknown> = {}) {
      const body = { deck, actor: "test-agent", name: "Test agent", ...ask };
      const isRead = ["deck", "slide", "notes"].includes(route);
      const query = new URLSearchParams(body as Record<string, string>);
      const response = await fetch(
        `http://localhost:${server.port}/agent/${route}${isRead ? `?${query}` : ""}`,
        isRead
          ? undefined
          : {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(body),
            },
      );
      return response.json();
    },
  };
}

export const freshDeck = () => `test-${crypto.randomUUID().slice(0, 8)}`;

type Wire = { cut(): Promise<void>; mend(): void };
const wires = new WeakMap<Page, Wire>();

/** Puts the page's socket to the server under the test's hand. */
async function wire(page: Page) {
  let isCut = false;
  const open = new Set<{ close(): Promise<void> }>();
  await page.routeWebSocket(/\/live/, (socket) => {
    if (isCut) {
      socket.close();
      return;
    }
    socket.connectToServer();
    open.add(socket);
  });
  wires.set(page, {
    async cut() {
      isCut = true;
      await Promise.all([...open].map((socket) => socket.close()));
      open.clear();
    },
    mend() {
      isCut = false;
    },
  });
}

/** Breaks the page's connection to the server, and brings it back. */
export function wireOf(page: Page) {
  const found = wires.get(page);
  if (!found) throw new Error("This page was not opened by the harness");
  return found;
}

/** Waits until the camera has stopped. */
export const settled = (page: Page) =>
  page.waitForFunction(() => !document.querySelector(".world.flying"));

/** A block's place on its slide, in slide pixels, as the browser draws it. */
export const boxOf = (page: Page, id: string): Promise<Box> =>
  page.locator(`[data-block="${id}"]`).evaluate((element) => {
    const { m41, m42 } = new DOMMatrix(getComputedStyle(element).transform);
    const html = element as HTMLElement;
    return { x: m41, y: m42, w: html.offsetWidth, h: html.offsetHeight };
  });

/** The middle of a block on the screen. */
export async function centreOf(page: Page, id: string) {
  const rect = await page.locator(`[data-block="${id}"]`).boundingBox();
  if (!rect) throw new Error(`No block ${id} on screen`);
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/** Screen pixels per slide pixel on the open slide. */
export const scaleOf = (page: Page) =>
  page.locator(".slide.open").evaluate((element) => {
    return element.getBoundingClientRect().width / (element as HTMLElement).offsetWidth;
  });

/** The ids of the selected blocks, as the page marks them. */
export const selected = (page: Page) =>
  page
    .locator("[data-selected]")
    .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-selected")));

export const MOD = process.platform === "darwin" ? "Meta" : "Control";

/** A point on the screen where a block is the topmost thing, so that a click there hits it. */
export async function openPointOf(page: Page, id: string) {
  const point = await page.locator(`[data-block="${id}"]`).evaluate((element) => {
    const rect = element.getBoundingClientRect();
    for (const fy of [0.5, 0.15, 0.85, 0.05, 0.95]) {
      for (const fx of [0.5, 0.15, 0.85, 0.05, 0.95]) {
        const x = rect.left + rect.width * fx;
        const y = rect.top + rect.height * fy;
        if (document.elementFromPoint(x, y)?.closest("[data-block]") === element) return { x, y };
      }
    }
    return null;
  });
  if (!point) throw new Error(`Block ${id} is covered`);
  return point;
}

/** Selects blocks as a person does: a click on the first, Shift and a click on each further one. */
export async function pick(page: Page, ids: string[]) {
  if (ids.length === 0) {
    await page.keyboard.press("Escape");
    return;
  }
  for (const [index, id] of ids.entries()) {
    const { x, y } = await openPointOf(page, id);
    if (index > 0) await page.keyboard.down("Shift");
    await page.mouse.click(x, y);
    if (index > 0) await page.keyboard.up("Shift");
  }
}
