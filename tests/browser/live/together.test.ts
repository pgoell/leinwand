import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import type { Page } from "playwright";
import { expect, test } from "vitest";
import { serve } from "../../../src/server/index.ts";
import type { Para, Session } from "../../../src/session/index.ts";
import { app, boxOf, freshDeck, openPointOf } from "../app.ts";

declare const leinwand: Session;

const { open, agent } = app();

const saved = (page: Page) => page.waitForFunction(() => leinwand.waiting() === 0);
const colour = (value: string, id: string) => [{ t: "set", id, path: "content/color", value }];
const textOf = (
  deck: { slides: Record<string, { blocks: Record<string, { content: { paras?: Para[] } }> }> },
  id: string,
) =>
  deck.slides.s2?.blocks[id]?.content.paras
    ?.map((para) => para.runs.map((run) => run.text).join(""))
    .join("\n");

test("a change to the text a person is typing in is refused with the reason, and lands once they are done", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  const { x, y } = await openPointOf(page, "s2b6");
  await page.mouse.dblclick(x, y);
  await page.keyboard.type("Typing ");

  const during = await agent(deck, "change", { base: 0, ops: colour("#e4572e", "s2b6") });
  expect(during.version).toBeUndefined();
  expect(during.refused).toMatchObject([
    {
      why: "locked",
      message: 'A person is typing in or moving "s2b6" right now. Try again when they are done.',
    },
  ]);
  const elsewhere = await agent(deck, "change", { base: 0, ops: colour("#e4572e", "s2b8") });
  expect(elsewhere.refused).toEqual([]);

  await page.keyboard.press("Escape");
  await saved(page);
  const now = (await agent(deck, "deck")).version;
  const after = await agent(deck, "change", { base: now, ops: colour("#e4572e", "s2b6") });
  expect(after.refused).toEqual([]);
  const final = await agent(deck, "deck");
  expect(final.slides.s2.blocks.s2b6.content.color).toBe("#e4572e");
  expect(textOf(final, "s2b6")).toContain("Typing ");
  await page.close();
});

test("a change to a block is refused while a person drags it", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  const from = await openPointOf(page, "s2b2");
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, from.y + 40, { steps: 4 });
  const box = { x: 0, y: 0, w: 100, h: 100 };
  const set = [{ t: "set", id: "s2b2", path: "box", value: box }];
  await expect
    .poll(async () => (await agent(deck, "change", { base: 0, ops: set })).refused[0]?.why)
    .toBe("locked");
  await page.mouse.up();
  await saved(page);
  expect((await boxOf(page, "s2b2")).x).toBeGreaterThan(120);
  await page.close();
});

test("a person drags one block and types in another while an agent changes a third, and all three are there after a reload on both sides", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  const text = await openPointOf(page, "s2b6");
  await page.mouse.dblclick(text.x, text.y);
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Typed while it happened.");
  const typedBeforeItLanded = (await agent(deck, "deck")).version;

  const during = await agent(deck, "change", { base: 0, ops: colour("#e4572e", "s2b9") });
  expect(during.refused).toEqual([]);
  expect(typedBeforeItLanded).toBe(0);

  const card = await openPointOf(page, "s2b4");
  await page.mouse.move(card.x, card.y);
  await page.mouse.down();
  await page.keyboard.down("Alt");
  await page.mouse.move(card.x + 30, card.y + 60, { steps: 5 });
  const midDrag = await agent(deck, "change", { base: 1, ops: colour("#1f5673", "s2b10") });
  expect(midDrag.refused).toEqual([]);
  await page.keyboard.up("Alt");
  await page.mouse.up();
  await saved(page);
  const dropped = await boxOf(page, "s2b4");
  expect(dropped.x).toBeGreaterThan(1300);
  expect(dropped.y).toBeGreaterThan(360);

  const check = async () => {
    const now = await agent(deck, "deck");
    expect(textOf(now, "s2b6")).toContain("Typed while it happened.");
    expect(now.slides.s2.blocks.s2b9.content.color).toBe("#e4572e");
    expect(now.slides.s2.blocks.s2b10.content.color).toBe("#1f5673");
    expect(now.slides.s2.blocks.s2b4.box).toEqual(dropped);
    expect(await page.evaluate(() => leinwand.deck().slides)).toEqual(now.slides);
  };
  await check();
  await page.reload();
  await page.waitForSelector('[data-block="s2b4"]');
  await check();
  expect(await page.evaluate(() => leinwand.notices())).toEqual([]);
  await page.close();
});

test("the deck is a file: a server that starts again on the same folder has every change", async () => {
  const data = await mkdtemp(`${tmpdir()}/leinwand-restart-`);
  const call = (port: number, route: string, init?: RequestInit) =>
    fetch(`http://localhost:${port}/${route}`, init).then((response) => response.json());
  const first = serve({ port: 0, data });
  await call(first.port, "deck?deck=kept");
  const body = JSON.stringify({
    deck: "kept",
    actor: "a",
    base: 0,
    ops: colour("#e4572e", "s2b1"),
  });
  await call(first.port, "agent/change", { method: "POST", body });
  await first.stop();

  const second = serve({ port: 0, data });
  const deck = await call(second.port, "deck?deck=kept");
  expect([deck.version, deck.slides.s2.blocks.s2b1.content.color]).toEqual([1, "#e4572e"]);
  await second.stop();
  await rm(data, { recursive: true, force: true });
});

test("letters typed right after an undo and a redo stay, whatever the server says meanwhile", async () => {
  const page = await open();
  const { x, y } = await openPointOf(page, "s2b5");
  await page.mouse.dblclick(x, y);
  await page.keyboard.press("Control+End");
  for (let round = 0; round < 12; round++) {
    await page.keyboard.type(" a");
    await page.keyboard.press("Control+z");
    await page.keyboard.press("Control+Shift+z");
    await page.keyboard.type("b");
  }
  await page.keyboard.press("Escape");
  await saved(page);
  const text = await page.locator('[data-block="s2b5"]').innerText();
  expect(text).toBe(`New boats${" ab".repeat(12)}`);
  await page.close();
});
