import type { Page } from "playwright";
import { expect, test } from "vitest";
import type { Session } from "../../src/session/index.ts";
import { app, type Box, boxOf, centreOf, MOD, scaleOf, selected } from "./app.ts";

declare const window: Window & { leinwand: Session };

const { open } = app();

const undo = (page: Page) => page.keyboard.press(`${MOD}+z`);
const version = (page: Page) => page.evaluate(() => window.leinwand.deck().version);
const inDeck = (page: Page, id: string) =>
  page.evaluate((block) => {
    const { slides } = window.leinwand.deck();
    return Object.values(slides).find(({ blocks }) => blocks[block])?.blocks[block]?.box;
  }, id);

/** A point of a block, from 0 at its left and top to 1 at its right and bottom. */
async function pointIn(page: Page, id: string, across: number, down: number) {
  const rect = await page.locator(`[data-block="${id}"]`).boundingBox();
  if (!rect) throw new Error(`No block ${id} on screen`);
  return {
    x: Math.round(rect.x + rect.width * across),
    y: Math.round(rect.y + rect.height * down),
  };
}

/** Where nothing covers a card of slide `s2`. */
const cardEdge = (page: Page, id: string) => pointIn(page, id, 0.5, 0.97);

type Point = { x: number; y: number };

/** Presses at a point and moves by slide pixels, without letting go. */
async function pull(page: Page, from: Point, way: Point) {
  const scale = await scaleOf(page);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + way.x * scale, from.y + way.y * scale, { steps: 4 });
}

async function pullHandle(page: Page, name: string, way: Point) {
  const rect = await page.locator(`[data-handle="${name}"] i`).boundingBox();
  if (!rect) throw new Error(`No handle ${name}`);
  await pull(page, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }, way);
}

async function withoutSnap(page: Page, drag: () => Promise<void>) {
  await page.keyboard.down("Alt");
  await drag();
  await page.mouse.up();
  await page.keyboard.up("Alt");
}

async function zoom(page: Page, at: Point, by: number) {
  const before = await scaleOf(page);
  await page.mouse.move(at.x, at.y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, by);
  await page.keyboard.up("Control");
  await page.waitForFunction((old) => {
    const slide = document.querySelector<HTMLElement>(".slide.open");
    return slide && slide.getBoundingClientRect().width / slide.offsetWidth !== old;
  }, before);
}

const shifted = (box: Box, x: number, y: number) => ({ ...box, x: box.x + x, y: box.y + y });

test("a click selects, Shift adds and removes, the empty slide deselects", async () => {
  const page = await open();
  const title = await centreOf(page, "s2b1");
  const card = await cardEdge(page, "s2b2");
  await page.mouse.click(title.x, title.y);
  expect(await selected(page)).toEqual(["s2b1"]);
  await page.mouse.click(card.x, card.y);
  expect(await selected(page)).toEqual(["s2b2"]);
  await page.keyboard.down("Shift");
  await page.mouse.click(title.x, title.y);
  expect(await selected(page)).toEqual(["s2b2", "s2b1"]);
  await page.mouse.click(card.x, card.y);
  expect(await selected(page)).toEqual(["s2b1"]);
  await page.mouse.click(card.x, card.y);
  await page.keyboard.up("Shift");
  await page.mouse.click(card.x, card.y);
  expect(await selected(page)).toEqual(["s2b2"]);
  await page.mouse.click(card.x, card.y + 100);
  expect(await selected(page)).toEqual([]);
  expect(await version(page)).toBe(0);
  await page.close();
});

test("the block under the pointer gets a light outline until it is selected", async () => {
  const page = await open();
  const { x, y } = await centreOf(page, "s2b1");
  await page.mouse.move(x, y);
  expect(await page.locator(".outline.hovered").count()).toBe(1);
  await page.mouse.click(x, y);
  expect(await page.locator(".outline.hovered").count()).toBe(0);
  await page.close();
});

test("a frame selects what it touches while it is drawn, and Shift adds", async () => {
  const page = await open();
  const from = await pointIn(page, "s2b2", 0.5, 1.1);
  await pull(page, from, { x: 0, y: -80 });
  expect(await selected(page)).toEqual(["s2b2"]);
  const far = await cardEdge(page, "s2b3");
  await page.mouse.move(far.x, far.y);
  expect(await selected(page)).toEqual(["s2b2", "s2b3"]);
  expect(await page.locator(".gestures .frame").count()).toBe(1);
  await page.mouse.up();
  expect(await page.locator(".gestures .frame").count()).toBe(0);

  await page.keyboard.down("Shift");
  await pull(page, await pointIn(page, "s2b1", 0.5, -0.2), { x: 10, y: 60 });
  await page.mouse.up();
  await page.keyboard.up("Shift");
  expect(await selected(page)).toEqual(["s2b2", "s2b3", "s2b1"]);
  await page.close();
});

test("a frame can start beside the slide", async () => {
  const page = await open();
  await page.mouse.move(100, 60);
  await page.mouse.down();
  const to = await pointIn(page, "s2b1", 0.1, 0.5);
  await page.mouse.move(to.x, to.y, { steps: 3 });
  await page.mouse.up();
  expect(await selected(page)).toEqual(["s2b1"]);
  await page.close();
});

test("a press and a drag select and move a block in one motion, and undo brings it back", async () => {
  const page = await open();
  const start = await boxOf(page, "s2b1");
  await withoutSnap(page, async () => {
    await pull(page, await centreOf(page, "s2b1"), { x: 137, y: 41 });
    expect(await selected(page)).toEqual(["s2b1"]);
    expect(await boxOf(page, "s2b1")).toEqual(shifted(start, 137, 41));
    expect(await version(page)).toBe(0);
    expect(await page.locator("[data-handle]").count()).toBe(0);
  });
  expect(await inDeck(page, "s2b1")).toEqual(shifted(start, 137, 41));
  expect(await version(page)).toBe(1);
  expect(await page.locator("[data-handle]").count()).toBe(8);
  await undo(page);
  expect(await boxOf(page, "s2b1")).toEqual(start);
  await page.close();
});

test("a press that moves two pixels is a click", async () => {
  const page = await open();
  const { x, y } = await centreOf(page, "s2b1");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 2, y);
  await page.mouse.up();
  expect(await version(page)).toBe(0);
  expect(await boxOf(page, "s2b1")).toEqual({ x: 120, y: 90, w: 1400, h: 120 });
  await page.close();
});

test("a drag on one of several moves them all, as one step of undo", async () => {
  const page = await open();
  const card = await cardEdge(page, "s2b2");
  const title = await centreOf(page, "s2b1");
  await page.mouse.click(card.x, card.y);
  await page.keyboard.down("Shift");
  await page.mouse.click(title.x, title.y);
  await page.keyboard.up("Shift");
  await withoutSnap(page, () => pull(page, card, { x: 50, y: 30 }));
  expect(await inDeck(page, "s2b1")).toEqual({ x: 170, y: 120, w: 1400, h: 120 });
  expect(await inDeck(page, "s2b2")).toEqual({ x: 170, y: 330, w: 520, h: 560 });
  expect(await selected(page)).toEqual(["s2b2", "s2b1"]);
  expect(await version(page)).toBe(1);
  await undo(page);
  expect(await inDeck(page, "s2b1")).toEqual({ x: 120, y: 90, w: 1400, h: 120 });
  expect(await inDeck(page, "s2b2")).toEqual({ x: 120, y: 300, w: 520, h: 560 });
  await page.close();
});

test("Escape puts a drag back, and the rest of that press does nothing", async () => {
  const page = await open();
  const start = await boxOf(page, "s2b1");
  await page.evaluate(() => {
    window.addEventListener("keydown", (event) => {
      document.title = event.key;
    });
  });
  const from = await centreOf(page, "s2b1");
  await pull(page, from, { x: 200, y: 200 });
  await page.keyboard.press("Escape");
  expect(await boxOf(page, "s2b1")).toEqual(start);
  await page.mouse.move(from.x + 90, from.y + 90);
  await page.mouse.up();
  expect(await boxOf(page, "s2b1")).toEqual(start);
  expect(await version(page)).toBe(0);
  expect(await page.title()).not.toBe("Escape");
  await page.close();
});

test("a move snaps to a neighbour with a guide, and Alt pressed on the way lets go", async () => {
  const page = await open();
  await pull(page, await centreOf(page, "s2b1"), { x: 576, y: 40 });
  expect((await boxOf(page, "s2b1")).x).toBe(700);
  expect(await page.locator('[data-guide="x"]').count()).toBeGreaterThan(0);
  await page.keyboard.down("Alt");
  expect((await boxOf(page, "s2b1")).x).toBe(696);
  expect(await page.locator("[data-guide]").count()).toBe(0);
  await page.keyboard.up("Alt");
  expect((await boxOf(page, "s2b1")).x).toBe(700);
  await page.mouse.up();
  expect(await page.locator("[data-guide]").count()).toBe(0);
  expect((await inDeck(page, "s2b1"))?.x).toBe(700);
  await undo(page);
  expect((await boxOf(page, "s2b1")).x).toBe(120);
  await page.close();
});

test("Shift keeps a move on one axis", async () => {
  const page = await open();
  await pull(page, await centreOf(page, "s2b1"), { x: 40, y: 230 });
  await page.keyboard.down("Shift");
  expect((await boxOf(page, "s2b1")).x).toBe(120);
  await page.keyboard.up("Shift");
  expect((await boxOf(page, "s2b1")).x).toBe(160);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.close();
});

test("the block stays under the pointer when zoomed in, and when the wheel turns mid-drag", async () => {
  const page = await open();
  await zoom(page, await centreOf(page, "s2b5"), -120);
  const scale = await scaleOf(page);
  expect(scale).toBeGreaterThan(2);
  const grabbed = await pointIn(page, "s2b5", 0.25, 0.5);
  const corner = await pointIn(page, "s2b5", 0, 0);
  await page.keyboard.down("Alt");
  await page.mouse.move(grabbed.x, grabbed.y);
  await page.mouse.down();
  await page.mouse.move(grabbed.x + 211, grabbed.y + 83, { steps: 3 });
  const isHeldAt = async (x: number, y: number) => {
    const now = await pointIn(page, "s2b5", 0, 0);
    expect(Math.abs(now.x - corner.x - x)).toBeLessThanOrEqual(scale / 2 + 0.1);
    expect(Math.abs(now.y - corner.y - y)).toBeLessThanOrEqual(scale / 2 + 0.1);
  };
  await isHeldAt(211, 83);
  const before = await page.locator(".slide.open").boundingBox();
  await page.mouse.wheel(0, 150);
  await page.waitForFunction(
    (old) => document.querySelector(".slide.open")?.getBoundingClientRect().y !== old,
    before?.y,
  );
  await isHeldAt(211, 83);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await page.close();
});

test.each([
  ["nw", { x: 160, y: 330, w: 480, h: 530 }],
  ["n", { x: 120, y: 330, w: 520, h: 530 }],
  ["ne", { x: 120, y: 330, w: 560, h: 530 }],
  ["e", { x: 120, y: 300, w: 560, h: 560 }],
  ["se", { x: 120, y: 300, w: 560, h: 590 }],
  ["s", { x: 120, y: 300, w: 520, h: 590 }],
  ["sw", { x: 160, y: 300, w: 480, h: 590 }],
  ["w", { x: 160, y: 300, w: 480, h: 560 }],
])("the %s handle resizes, and undo brings the size back", async (name, after) => {
  const page = await open();
  const card = await cardEdge(page, "s2b2");
  await page.mouse.click(card.x, card.y);
  await withoutSnap(page, async () => {
    await pullHandle(page, name, { x: 40, y: 30 });
    expect(await boxOf(page, "s2b2")).toEqual(after);
    expect(await version(page)).toBe(0);
  });
  expect(await inDeck(page, "s2b2")).toEqual(after);
  expect(await version(page)).toBe(1);
  await undo(page);
  expect(await boxOf(page, "s2b2")).toEqual({ x: 120, y: 300, w: 520, h: 560 });
  await page.close();
});

test("a resize snaps to a neighbour, never flips, and Escape cancels it", async () => {
  const page = await open();
  const card = await cardEdge(page, "s2b2");
  await page.mouse.click(card.x, card.y);
  await pullHandle(page, "e", { x: 57, y: 0 });
  expect((await boxOf(page, "s2b2")).w).toBe(580);
  expect(await page.locator('[data-guide="x"]').count()).toBe(1);
  await page.mouse.move(5, card.y);
  expect(await boxOf(page, "s2b2")).toEqual({ x: 120, y: 300, w: 8, h: 560 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await boxOf(page, "s2b2")).toEqual({ x: 120, y: 300, w: 520, h: 560 });
  expect(await version(page)).toBe(0);
  await page.close();
});

test("several blocks resize together", async () => {
  const page = await open();
  await pull(page, await pointIn(page, "s2b2", 0.02, 1.1), { x: 700, y: -70 });
  await page.mouse.up();
  expect(await selected(page)).toEqual(["s2b2", "s2b3"]);
  await withoutSnap(page, () => pullHandle(page, "se", { x: -550, y: -280 }));
  expect(await inDeck(page, "s2b2")).toEqual({ x: 120, y: 300, w: 260, h: 280 });
  expect(await inDeck(page, "s2b3")).toEqual({ x: 410, y: 300, w: 260, h: 280 });
  await undo(page);
  expect(await inDeck(page, "s2b3")).toEqual({ x: 700, y: 300, w: 520, h: 560 });
  await page.close();
});

test("a picture keeps its shape at a corner until Shift is held", async () => {
  const page = await open({ slide: "s3" });
  const picture = await centreOf(page, "s3b3");
  await page.mouse.click(picture.x, picture.y);
  await withoutSnap(page, async () => {
    await pullHandle(page, "se", { x: -76, y: -100 });
    expect(await boxOf(page, "s3b3")).toEqual({ x: 1040, y: 240, w: 684, h: 513 });
    await page.keyboard.down("Shift");
    expect(await boxOf(page, "s3b3")).toEqual({ x: 1040, y: 240, w: 684, h: 470 });
    await page.keyboard.up("Shift");
  });
  expect(await inDeck(page, "s3b3")).toEqual({ x: 1040, y: 240, w: 684, h: 513 });
  await undo(page);
  expect(await boxOf(page, "s3b3")).toEqual({ x: 1040, y: 240, w: 760, h: 570 });
  await page.close();
});

test("handles keep their size on screen, and each can be hit on at least 14 pixels", async () => {
  const page = await open();
  const card = await centreOf(page, "s2b5");
  await page.mouse.click(card.x, card.y);
  const sizes = () =>
    page
      .locator("[data-handle]")
      .evaluateAll((all) =>
        all.map((each) => [
          Math.round(each.getBoundingClientRect().width),
          Math.round(each.getBoundingClientRect().height),
        ]),
      );
  const before = await sizes();
  expect(before.length).toBe(8);
  expect(Math.min(...before.flat())).toBeGreaterThanOrEqual(14);
  await zoom(page, card, -100);
  expect(Math.min(...(await sizes()).flat())).toBeGreaterThanOrEqual(14);
  const corners = (all: number[][]) => all.slice(4);
  expect(corners(await sizes())).toEqual(corners(before));
  await page.close();
});

test("a double-click opens a text where it was clicked, and its pointer is left alone", async () => {
  const page = await open();
  const { x, y } = await pointIn(page, "s2b1", 0.2, 0.5);
  await page.mouse.dblclick(x, y);
  const editing = () => page.evaluate(() => window.leinwand.editing());
  expect(await editing()).toEqual({ id: "s2b1", caret: { x, y } });
  expect(await selected(page)).toEqual(["s2b1"]);
  expect(await page.locator(".outline.editing").count()).toBe(1);
  await page.evaluate(() => {
    window.addEventListener(
      "pointerup",
      (event) => {
        document.title = String(event.defaultPrevented);
      },
      true,
    );
  });
  await pull(page, { x, y }, { x: 80, y: 20 });
  await page.mouse.up();
  expect(await page.title()).toBe("false");
  expect(await boxOf(page, "s2b1")).toEqual({ x: 120, y: 90, w: 1400, h: 120 });
  expect((await editing())?.id).toBe("s2b1");

  const card = await cardEdge(page, "s2b2");
  await page.mouse.dblclick(card.x, card.y);
  expect(await editing()).toBeNull();
  expect(await selected(page)).toEqual(["s2b2"]);
  await page.close();
});

test("while a text is typed in, its handles resize it and lie outside it", async () => {
  const page = await open();
  const { x, y } = await pointIn(page, "s2b1", 0.2, 0.5);
  await page.mouse.dblclick(x, y);
  const text = await page.locator('[data-block="s2b1"]').boundingBox();
  const inside = await page.evaluate(
    (rect) => {
      const near = [rect.x + 1, rect.y + rect.height / 2] as const;
      return document
        .elementFromPoint(...near)
        ?.closest("[data-block]")
        ?.getAttribute("data-block");
    },
    text as NonNullable<typeof text>,
  );
  expect(inside).toBe("s2b1");
  await withoutSnap(page, async () => {
    const handle = await page.locator('[data-handle="e"]').boundingBox();
    if (!handle) throw new Error("No handle");
    await pull(
      page,
      { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 },
      { x: -200, y: 0 },
    );
  });
  expect((await inDeck(page, "s2b1"))?.w).toBe(1200);
  expect((await page.evaluate(() => window.leinwand.editing()))?.id).toBe("s2b1");
  await undo(page);
  expect((await inDeck(page, "s2b1"))?.w).toBe(1400);
  await page.close();
});

test("a drag among 200 slides touches only the block that moves", async () => {
  const page = await open({ query: "?slides=200" });
  await pull(page, await centreOf(page, "s2b1"), { x: 20, y: 10 });
  await page.evaluate(() => {
    const touched = new Set<string>();
    new MutationObserver((changes) => {
      for (const { target } of changes) {
        const element = target as Element;
        if (element.closest(".gestures, .chrome") || element.matches(".viewport")) continue;
        touched.add(element.getAttribute("data-block") ?? element.className);
        document.title = [...touched].join();
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  });
  const from = await centreOf(page, "s2b1");
  await page.mouse.move(from.x + 200, from.y + 100, { steps: 20 });
  await page.mouse.up();
  expect((await inDeck(page, "s2b1"))?.x).toBeGreaterThan(300);
  expect((await page.title()).split(",").filter((name) => name !== "slide open")).toEqual(["s2b1"]);
  await page.close();
});
