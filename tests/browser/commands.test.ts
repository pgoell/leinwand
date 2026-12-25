import type { Page } from "playwright";
import { expect, test } from "vitest";
import type { Deck } from "../../src/deck/index.js";
import type { Placed, Session } from "../../src/session/index.ts";
import { app, boxOf, MOD, settled } from "./app.ts";

declare const window: { leinwand: Session };

const { open } = app();

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const select = (page: Page, ...ids: string[]) =>
  page.evaluate((list) => window.leinwand.select(list), ids);
const selection = (page: Page) => page.evaluate(() => window.leinwand.selection());
const editing = (page: Page) => page.evaluate(() => window.leinwand.editing());
const openSlide = (page: Page) => page.evaluate(() => window.leinwand.openSlide());
const deckOf = (page: Page): Promise<Deck> => page.evaluate(() => window.leinwand.deck());
const undo = (page: Page) => page.keyboard.press(`${MOD}+z`);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

async function blocksOf(page: Page, slide = "s2") {
  const deck = await deckOf(page);
  return Object.entries(deck.slides[slide]?.blocks ?? {})
    .sort(([, a], [, b]) => (a.order < b.order ? -1 : 1))
    .map(([id, block]) => ({ id, ...(block as Placed) }));
}
const orderOf = async (page: Page, slide?: string) =>
  (await blocksOf(page, slide)).map(({ id }) => id);

/** What a person sees at the end of one step: the version went up by one, and one undo takes it back. */
async function oneStep(page: Page, act: () => Promise<unknown>) {
  const before = await deckOf(page);
  await act();
  await page.waitForFunction((version) => window.leinwand.deck().version > version, before.version);
  const after = await deckOf(page);
  expect(after.version).toBe(before.version + 1);
  return async () => {
    await undo(page);
    expect((await deckOf(page)).slides).toEqual(before.slides);
    await page.keyboard.press(`${MOD}+Shift+z`);
    expect((await deckOf(page)).slides).toEqual(after.slides);
    await undo(page);
    expect((await deckOf(page)).slides).toEqual(before.slides);
  };
}

/** Puts something on the clipboard as another page would. */
const pasteFromElsewhere = (page: Page, data: { types?: Record<string, string>; png?: string }) =>
  page.evaluate(({ types = {}, png }) => {
    const clipboardData = new DataTransfer();
    for (const [type, value] of Object.entries(types)) clipboardData.setData(type, value);
    if (png) {
      const bytes = Uint8Array.from(atob(png), (character) => character.charCodeAt(0));
      clipboardData.items.add(new File([bytes], "picture.png", { type: "image/png" }));
    }
    const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    document.body.dispatchEvent(event);
  }, data);

test.each(["Delete", "Backspace"])("%s deletes what is selected", async (key) => {
  const page = await open();
  await select(page, "s2b2", "s2b5");
  const takeBack = await oneStep(page, () => page.keyboard.press(key));
  expect(await page.locator('[data-block="s2b2"], [data-block="s2b5"]').count()).toBe(0);
  expect(await selection(page)).toEqual([]);
  await takeBack();
  expect(await page.locator('[data-block="s2b2"]').count()).toBe(1);
  await page.close();
});

test("arrows nudge by 1, with Shift by 10, one step for each press", async () => {
  const page = await open();
  await select(page, "s2b1", "s2b2");
  const takeBack = await oneStep(page, () => page.keyboard.press("ArrowRight"));
  expect(await boxOf(page, "s2b1")).toMatchObject({ x: 121, y: 90 });
  expect(await boxOf(page, "s2b2")).toMatchObject({ x: 121, y: 300 });
  await takeBack();
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("ArrowLeft");
  expect(await boxOf(page, "s2b1")).toMatchObject({ x: 119, y: 80 });
  await undo(page);
  expect(await boxOf(page, "s2b1")).toMatchObject({ x: 120, y: 80 });
  await page.close();
});

test("a held arrow moves at once and is one step", async () => {
  const page = await open();
  await select(page, "s2b1");
  const takeBack = await oneStep(page, async () => {
    for (let count = 1; count <= 5; count++) {
      await page.keyboard.down("ArrowDown");
      expect(await boxOf(page, "s2b1")).toMatchObject({ y: 90 + count });
    }
    await page.keyboard.up("ArrowDown");
  });
  expect((await blocksOf(page))[0]?.box.y).toBe(95);
  await takeBack();
  await page.close();
});

test("a nudge that is under way lands before the next command", async () => {
  const page = await open();
  await select(page, "s2b1");
  await page.keyboard.down("ArrowDown");
  await page.keyboard.press(`${MOD}+z`);
  expect(await boxOf(page, "s2b1")).toMatchObject({ y: 90 });
  await page.keyboard.up("ArrowDown");
  expect(await page.evaluate(() => window.leinwand.canUndo())).toBe(false);
  await page.close();
});

test("redo has two keys", async () => {
  const page = await open();
  await select(page, "s2b1");
  await page.keyboard.press("ArrowDown");
  for (const key of [`${MOD}+y`, `${MOD}+Shift+z`]) {
    await undo(page);
    expect(await boxOf(page, "s2b1")).toMatchObject({ y: 90 });
    await page.keyboard.press(key);
    expect(await boxOf(page, "s2b1")).toMatchObject({ y: 91 });
  }
  await page.close();
});

test("select all, and Escape goes out one step at a time", async () => {
  const page = await open();
  await page.keyboard.press(`${MOD}+a`);
  expect((await selection(page)).length).toBe(10);
  await page.keyboard.press("Escape");
  expect(await selection(page)).toEqual([]);
  expect(await openSlide(page)).toBe("s2");
  await page.keyboard.press("Escape");
  expect(await openSlide(page)).toBeNull();
  await page.close();
});

test("the bracket keys change what lies in front", async () => {
  const page = await open();
  const start = await orderOf(page);
  const others = start.filter((id) => id !== "s2b2" && id !== "s2b4");
  await select(page, "s2b4", "s2b2");

  const front = await oneStep(page, () => page.keyboard.press(`${MOD}+Shift+BracketRight`));
  expect(await orderOf(page)).toEqual([...others, "s2b2", "s2b4"]);
  await front();
  const back = await oneStep(page, () => page.keyboard.press(`${MOD}+Shift+BracketLeft`));
  expect(await orderOf(page)).toEqual(["s2b2", "s2b4", ...others]);
  await back();
  const forward = await oneStep(page, () => page.keyboard.press(`${MOD}+]`));
  expect((await orderOf(page)).slice(0, 5)).toEqual(["s2b1", "s2b3", "s2b2", "s2b5", "s2b4"]);
  await forward();
  const backward = await oneStep(page, () => page.keyboard.press(`${MOD}+[`));
  expect((await orderOf(page)).slice(0, 4)).toEqual(["s2b2", "s2b1", "s2b4", "s2b3"]);
  await backward();
  await page.close();
});

test("bringing the front block to the front is no step", async () => {
  const page = await open();
  await select(page, "s2b10");
  await page.keyboard.press(`${MOD}+]`);
  await page.keyboard.press(`${MOD}+Shift+]`);
  expect((await deckOf(page)).version).toBe(0);
  await page.close();
});

test("duplicate puts selected copies in front, down and to the right", async () => {
  const page = await open();
  await select(page, "s2b2", "s2b5");
  const takeBack = await oneStep(page, () => page.keyboard.press(`${MOD}+d`));
  const copies = (await blocksOf(page)).slice(-2);
  expect(copies.map(({ box }) => [box.x, box.y])).toEqual([
    [144, 324],
    [184, 364],
  ]);
  expect(await selection(page)).toEqual(copies.map(({ id }) => id));
  await takeBack();
  await page.close();
});

test("copy and paste on the same slide, again and again", async () => {
  const page = await open();
  await select(page, "s2b2", "s2b5");
  await page.keyboard.press(`${MOD}+c`);
  const takeBack = await oneStep(page, () => page.keyboard.press(`${MOD}+v`));
  const first = (await blocksOf(page)).slice(-2);
  expect(first.map(({ box }) => box.x)).toEqual([144, 184]);
  expect(await selection(page)).toEqual(first.map(({ id }) => id));
  await takeBack();
  await page.keyboard.press(`${MOD}+v`);
  await oneStep(page, () => page.keyboard.press(`${MOD}+v`));
  expect((await blocksOf(page)).slice(-2).map(({ box }) => box.x)).toEqual([168, 208]);
  await page.close();
});

test("cut takes blocks to the same place on another slide", async () => {
  const page = await open();
  await select(page, "s2b5");
  const takeBack = await oneStep(page, () => page.keyboard.press(`${MOD}+x`));
  expect(await orderOf(page)).not.toContain("s2b5");
  await takeBack();
  await select(page, "s2b5");
  await page.keyboard.press(`${MOD}+x`);
  await page.keyboard.press("Escape");
  await settled(page);
  await page.click('[data-slide="s3"]');
  await settled(page);
  await oneStep(page, () => page.keyboard.press(`${MOD}+v`));
  const pasted = (await blocksOf(page, "s3")).at(-1);
  expect(pasted).toMatchObject({ box: { x: 160, y: 340, w: 440, h: 80 } });
  expect(pasted?.content).toMatchObject({ paras: [{ runs: [{ text: "New boats" }] }] });
  expect(await selection(page)).toEqual([pasted?.id]);
  await page.close();
});

test("a cut block comes back to where it was", async () => {
  const page = await open();
  await select(page, "s2b5");
  await page.keyboard.press(`${MOD}+x`);
  await page.keyboard.press(`${MOD}+v`);
  expect((await blocksOf(page)).at(-1)?.box).toMatchObject({ x: 160, y: 340 });
  await page.close();
});

test("copied blocks are plain text for other programs", async () => {
  const page = await open();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await select(page, "s2b1", "s2b2", "s2b5");
  await page.keyboard.press(`${MOD}+c`);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toBe("Three things this season\n\nNew boats");
  await page.close();
});

test("text from elsewhere becomes a text block that fits on the slide", async () => {
  const page = await open();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => navigator.clipboard.writeText("Low tide\nHigh tide\n"));
  const takeBack = await oneStep(page, () => page.keyboard.press(`${MOD}+v`));
  const short = (await blocksOf(page)).at(-1);
  expect(short?.content).toMatchObject({
    type: "text",
    size: 40,
    paras: [{ runs: [{ text: "Low tide" }] }, { runs: [{ text: "High tide" }] }],
  });
  await takeBack();
  await page.evaluate(() => navigator.clipboard.writeText("Water under the keel. ".repeat(150)));
  await page.keyboard.press(`${MOD}+v`);
  const long = (await blocksOf(page)).at(-1);
  expect(long?.box.y).toBeGreaterThan(0);
  expect((long?.box.y ?? 0) + (long?.box.h ?? 0)).toBeLessThan(1080);
  const drawn = page.locator(`[data-block="${long?.id}"] .text`);
  expect(await drawn.evaluate((element) => element.scrollHeight)).toBeLessThanOrEqual(
    long?.box.h ?? 0,
  );
  await page.close();
});

test("a picture on the clipboard is added", async () => {
  const page = await open();
  const takeBack = await oneStep(page, () => pasteFromElsewhere(page, { png: PNG }));
  const { id, content } = (await blocksOf(page)).at(-1) ?? {};
  expect(content?.type).toBe("image");
  expect(await selection(page)).toEqual([id]);
  await takeBack();
  await page.close();
});

test("blocks on the clipboard that are not ours or broken are left out", async () => {
  const page = await open();
  const type = "application/x-leinwand-blocks";
  const box = { x: 0, y: 0, w: 10, h: 10 };
  for (const blocks of [
    "{",
    "null",
    JSON.stringify([{ box, content: { type: "text" } }]),
    JSON.stringify([{ box, content: { type: "toString" } }]),
    JSON.stringify([{ box: { x: "1" }, content: { type: "shape", shape: "rect", fill: "red" } }]),
  ])
    await pasteFromElsewhere(page, { types: { [type]: blocks } });
  expect((await deckOf(page)).version).toBe(0);
  await page.close();
});

test("Enter opens the one selected text with all of it marked, a letter at its end", async () => {
  const page = await open();
  await select(page, "s2b1");
  await page.keyboard.press("Enter");
  expect(await editing(page)).toEqual({ id: "s2b1", caret: "all" });
  await select(page);
  await select(page, "s2b1");
  await page.keyboard.press("x");
  expect(await editing(page)).toEqual({ id: "s2b1", caret: "end" });
  await select(page, "s2b2");
  await page.keyboard.press("x");
  await page.keyboard.press("Enter");
  expect(await editing(page)).toBeNull();
  await page.close();
});

test("no key and no clipboard is taken from a text or a field", async () => {
  const page = await open();
  const kept = () =>
    page.evaluate(() => {
      const seen: string[] = [];
      Object.assign(window, { seen });
      for (const type of ["keydown", "copy", "cut", "paste"])
        globalThis.addEventListener(type, (event) => {
          if (event.defaultPrevented) seen.push(type);
        });
    });
  await kept();
  const keys = ["Delete", "ArrowLeft", "a", "Enter", `${MOD}+c`, `${MOD}+x`, `${MOD}+v`];
  await page.evaluate(() => window.leinwand.edit("s2b1"));
  await page.evaluate(() => {
    const field = document.createElement("input");
    field.id = "field";
    document.body.append(field);
  });
  for (const key of keys) await page.keyboard.press(key);
  await page.evaluate(() => window.leinwand.stopEditing());
  await page.focus("#field");
  for (const key of keys) await page.keyboard.press(key);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  expect((await deckOf(page)).version).toBe(0);
  await page.close();
});

test("the toolbar adds shapes to the middle, in front and selected", async () => {
  const page = await open();
  for (const [name, shape] of [
    ["Add rectangle", "rect"],
    ["Add ellipse", "ellipse"],
  ] as const) {
    const takeBack = await oneStep(page, () => button(page, name).click());
    const added = (await blocksOf(page)).at(-1);
    const { x = 0, y = 0, w = 0, h = 0 } = added?.box ?? {};
    expect(added?.content).toMatchObject({ type: "shape", shape });
    expect([x + w / 2, y + h / 2]).toEqual([960, 540]);
    expect(await selection(page)).toEqual([added?.id]);
    await takeBack();
  }
  await page.close();
});

test("a new text is empty and open for typing", async () => {
  const page = await open();
  await oneStep(page, () => button(page, "Add text").click());
  const added = (await blocksOf(page)).at(-1);
  expect(added?.content).toEqual({
    type: "text",
    paras: [{ runs: [{ text: "" }] }],
    size: 40,
    color: "#1d2733",
    align: "left",
  });
  expect(await editing(page)).toEqual({ id: added?.id, caret: "all" });
  await page.close();
});

test("Add picture opens a file, and it keeps its proportions", async () => {
  const page = await open();
  const wide = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1600;
    canvas.height = 400;
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  });
  const takeBack = await oneStep(page, async () => {
    const chooser = page.waitForEvent("filechooser");
    await button(page, "Add picture").click();
    await (await chooser).setFiles({
      name: "wide.png",
      mimeType: "image/png",
      buffer: Buffer.from(wide, "base64"),
    });
  });
  const added = (await blocksOf(page)).at(-1);
  expect(added?.box).toEqual({ x: 560, y: 440, w: 800, h: 200 });
  const image = page.locator(`[data-block="${added?.id}"] img`);
  await image.evaluate((element) => (element as HTMLImageElement).decode());
  await takeBack();
  await page.close();
});

test("a file that is no picture says so and changes nothing", async () => {
  const page = await open();
  await page.setInputFiles('input[type="file"]', {
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from("no picture"),
  });
  await page.getByRole("alert").waitFor();
  expect((await deckOf(page)).version).toBe(0);
  await page.close();
});

test("undo, redo and all slides follow what can be done", async () => {
  const page = await open();
  expect(await button(page, "Undo").isDisabled()).toBe(true);
  await button(page, "Add rectangle").click();
  expect(await button(page, "Redo").isDisabled()).toBe(true);
  await button(page, "Undo").click();
  expect((await blocksOf(page)).length).toBe(10);
  expect(await button(page, "Undo").isDisabled()).toBe(true);
  await button(page, "Redo").click();
  expect((await blocksOf(page)).length).toBe(11);
  await button(page, "All slides").click();
  expect(await openSlide(page)).toBeNull();
  expect(await button(page, "All slides").count()).toBe(0);
  for (const name of ["Add text", "Add rectangle", "Add ellipse", "Add picture"])
    expect(await button(page, name).isDisabled()).toBe(true);
  await page.close();
});

test("the toolbar leaves the focus where it is", async () => {
  const page = await open();
  await page.evaluate(() => {
    const field = document.createElement("input");
    field.id = "field";
    document.body.append(field);
    field.focus();
  });
  for (const name of ["Add rectangle", "Undo", "Undo"])
    await button(page, name).click({ force: true });
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("field");
  await page.close();
});
