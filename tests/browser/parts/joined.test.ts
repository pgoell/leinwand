import type { Page } from "playwright";
import { expect, test } from "vitest";
import type { Para, Session } from "../../../src/session/index.ts";
import { app, MOD, openPointOf, pick } from "../app.ts";

declare const leinwand: Session;

const { open } = app();

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const block = (page: Page, id: string) =>
  page.evaluate((blockId) => leinwand.deck().slides.s2?.blocks[blockId], id);
const parasOf = async (page: Page, id: string) =>
  ((await block(page, id))?.content as { paras: Para[] } | undefined)?.paras;
const front = (page: Page) =>
  page.evaluate(() => {
    const blocks = Object.entries(leinwand.deck().slides.s2?.blocks ?? {});
    return blocks.sort(([, a], [, b]) => (a.order < b.order ? 1 : -1))[0]?.[0];
  });

test("the bar makes a selected text bold and a list, each one step of undo", async () => {
  const page = await open();
  await pick(page, ["s2b5"]);
  await button(page, "Bold").click();
  expect(await parasOf(page, "s2b5")).toEqual([{ runs: [{ text: "New boats", bold: true }] }]);
  expect(await page.locator('[data-block="s2b5"] strong').innerText()).toBe("New boats");
  await button(page, "Bullets").click();
  expect((await parasOf(page, "s2b5"))?.[0]?.list).toBe("bullet");
  expect(await page.locator('[data-block="s2b5"] ul > li').count()).toBe(1);

  await page.keyboard.press(`${MOD}+z`);
  expect((await parasOf(page, "s2b5"))?.[0]?.list).toBeUndefined();
  await page.keyboard.press(`${MOD}+z`);
  expect(await parasOf(page, "s2b5")).toEqual([{ runs: [{ text: "New boats" }] }]);
  await page.close();
});

test("the bar makes the marked words italic while the text is typed in", async () => {
  const page = await open();
  const { x, y } = await openPointOf(page, "s2b5");
  await page.mouse.dblclick(x, y);
  await page.keyboard.press(`${MOD}+a`);
  await button(page, "Italic").click();
  await expect.poll(() => button(page, "Italic").getAttribute("class")).toContain("on");
  await page.keyboard.type("Old boats");
  await page.keyboard.press("Escape");
  expect(await parasOf(page, "s2b5")).toEqual([{ runs: [{ text: "Old boats", italic: true }] }]);
  await page.close();
});

test("Delete removes the selection, the bar's buttons order and delete, and undo brings it back", async () => {
  const page = await open();
  await pick(page, ["s2b5", "s2b7"]);
  await page.keyboard.press("Delete");
  expect([await block(page, "s2b5"), await block(page, "s2b7")]).toEqual([undefined, undefined]);
  await page.keyboard.press(`${MOD}+z`);
  expect(await block(page, "s2b5")).toBeDefined();
  expect(await block(page, "s2b7")).toBeDefined();

  await pick(page, ["s2b1"]);
  await button(page, "Bring to front").click();
  expect(await front(page)).toBe("s2b1");
  await page.keyboard.press(`${MOD}+z`);
  expect(await front(page)).not.toBe("s2b1");

  await button(page, "Duplicate").click();
  const copy = (await page.evaluate(() => leinwand.selection()))[0] ?? "";
  expect(copy).not.toBe("s2b1");
  await button(page, "Delete").click();
  expect(await block(page, copy)).toBeUndefined();
  expect(await page.evaluate(() => leinwand.selection())).toEqual([]);
  await page.close();
});

test("the bar stays while typing makes the box taller, and follows it", async () => {
  const page = await open();
  const { x, y } = await openPointOf(page, "s2b5");
  await page.mouse.dblclick(x, y);
  const before = await page.locator(".bar").boundingBox();
  for (let line = 0; line < 3; line++) await page.keyboard.press("Enter");
  await page.keyboard.type("more");
  expect(await page.locator(".bar").isVisible()).toBe(true);
  expect((await page.locator(".bar").boundingBox())?.y).toBe(before?.y);
  await page.close();
});

test("a larger font steps every text from its own size and makes its box fit, as one step", async () => {
  const page = await open();
  await pick(page, ["s2b1", "s2b6"]);
  const sizes = async () =>
    Promise.all(
      ["s2b1", "s2b6"].map(async (id) => (await block(page, id))?.content.size as number),
    );
  expect(await sizes()).toEqual([64, 32]);
  for (let step = 0; step < 4; step++) await button(page, "Larger text").click();
  expect(await sizes()).toEqual([144, 56]);
  const fits = await page.locator('[data-block="s2b1"]').evaluate((element) => {
    const text = element.firstElementChild as HTMLElement;
    return text.scrollHeight <= (element as HTMLElement).offsetHeight;
  });
  expect(fits).toBe(true);
  expect((await block(page, "s2b1"))?.box?.h).toBeGreaterThan(120);
  await page.keyboard.press(`${MOD}+z`);
  expect(await sizes()).toEqual([120, 48]);
  for (let step = 0; step < 3; step++) await page.keyboard.press(`${MOD}+z`);
  expect(await sizes()).toEqual([64, 32]);
  expect((await block(page, "s2b1"))?.box?.h).toBe(120);
  await page.close();
});

test("undo in an open text ends the typing once it reaches a step about something else", async () => {
  const page = await open();
  await pick(page, ["s2b5"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.keyboard.type("ABC");
  await page.keyboard.press(`${MOD}+z`);
  expect(await parasOf(page, "s2b5")).toEqual([{ runs: [{ text: "New boats" }] }]);
  expect((await page.evaluate(() => leinwand.editing()))?.id).toBe("s2b5");
  await page.keyboard.press(`${MOD}+z`);
  expect(await page.evaluate(() => leinwand.editing())).toBeNull();
  expect((await block(page, "s2b5"))?.box?.y).toBe(340);
  await page.close();
});

test("the bar hides while a frame is drawn and when the selection leaves the screen", async () => {
  const page = await open();
  await page.mouse.move(250, 250);
  await page.mouse.down();
  await page.mouse.move(900, 700, { steps: 4 });
  expect((await page.evaluate(() => leinwand.selection())).length).toBeGreaterThan(0);
  expect(await page.locator(".bar").count()).toBe(0);
  await page.mouse.up();
  expect(await page.locator(".bar").count()).toBe(1);
  await page.mouse.wheel(0, 3000);
  await expect.poll(() => page.locator(".bar").count()).toBe(0);
  await page.close();
});
