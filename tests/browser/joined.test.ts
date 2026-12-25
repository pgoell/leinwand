import type { Page } from "playwright";
import { expect, test } from "vitest";
import type { Para, Session } from "../../src/session/index.ts";
import { app, MOD, openPointOf, pick } from "./app.ts";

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
