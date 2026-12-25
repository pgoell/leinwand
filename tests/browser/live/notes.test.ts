import type { Page } from "playwright";
import { expect, test } from "vitest";
import type { Session } from "../../../src/session/index.ts";
import { app, boxOf, centreOf, freshDeck, MOD, pick, selected, wireOf } from "../app.ts";

declare const leinwand: Session;

const { open, agent } = app();

const field = (page: Page) => page.getByLabel("Note to an agent", { exact: true });
const cards = (page: Page) => page.locator(".note");
const line = (page: Page) => cards(page).last().locator(".note-line");
const marks = (page: Page) => page.locator("[data-mark]");
const versionOf = async (deck: string) => (await agent(deck, "deck")).version;
const textOf = (page: Page, id: string) => page.locator(`[data-block="${id}"]`).innerText();

async function write(page: Page, ids: string[], text: string) {
  await pick(page, ids);
  await page.keyboard.press(`${MOD}+Enter`);
  await field(page).waitFor();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

const newText = (id: string, text: string) => ({
  t: "set",
  id,
  path: "content/paras",
  value: [{ runs: [{ text }] }],
});
const newColor = (id: string) => ({ t: "set", id, path: "content/color", value: "#0f766e" });

test("a note goes to the agent with its block, shows each state, and one undo takes all of the answer back", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  const other = await open({ deck });
  const before = await page.evaluate(() => leinwand.deck().slides);

  await write(page, ["s2b1"], "shorter");
  await expect(field(page).count()).resolves.toBe(0);
  await expect.poll(() => cards(page).locator("strong").allInnerTexts()).toEqual(["shorter"]);
  expect(await line(page).innerText()).toContain("No agent is connected");
  expect(await selected(page)).toEqual(["s2b1"]);

  const { note } = await agent(deck, "notes", { wait: 1 });
  expect(note).toMatchObject({ text: "shorter", slide: "s2", blocks: [{ id: "s2b1" }] });
  expect(note.blocks[0].content.paras).toEqual([{ runs: [{ text: "Three things this season" }] }]);
  await expect.poll(() => line(page).innerText()).toBe("Test agent is working on it");
  expect(await marks(page).count()).toBe(0);

  const change = async (op: object) =>
    agent(deck, "change", { base: await versionOf(deck), ops: [op], note: note.id });
  expect((await change(newText("s2b1", "This season"))).refused).toEqual([]);
  expect((await change(newColor("s2b5"))).refused).toEqual([]);
  await expect.poll(() => textOf(page, "s2b1")).toBe("This season");
  await expect.poll(() => marks(page).allInnerTexts()).toEqual(["Test agent", "Test agent"]);

  await agent(deck, "answer", { note: note.id, text: "Cut to two words." });
  await expect.poll(() => line(page).innerText()).toBe("Cut to two words.");
  await page.getByRole("button", { name: "Undo", exact: true }).last().waitFor();
  expect(await cards(page).getByText("Undo").count()).toBe(1);
  expect(await cards(other).count()).toBe(0);

  await page.keyboard.press(`${MOD}+z`);
  expect(await page.evaluate(() => leinwand.deck().slides)).toEqual(before);
  expect(await cards(page).getByText("Undo").count()).toBe(0);
  await page.close();
  await other.close();
});

test("the button on an answer takes it back, and is there only while it is the last step", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  await write(page, ["s2b1"], "greener");
  const { note } = await agent(deck, "notes", { wait: 1 });
  await agent(deck, "change", { base: 0, ops: [newColor("s2b1")], note: note.id });
  await agent(deck, "answer", { note: note.id, text: "It is green." });
  const undo = cards(page).getByText("Undo");
  await undo.waitFor();

  await page.keyboard.press("ArrowRight");
  await expect.poll(() => undo.count()).toBe(0);
  await page.keyboard.press(`${MOD}+z`);
  await undo.click();
  const color = () =>
    page.evaluate(() => leinwand.deck().slides.s2?.blocks.s2b1?.content.color as string);
  expect(await color()).toBe("#1d2733");
  expect(await selected(page)).toEqual(["s2b1"]);
  await page.close();
});

test("keys typed in the note reach only the note, and Escape gives the keys back", async () => {
  const page = await open();
  const before = await page.evaluate(() => leinwand.deck());
  await pick(page, ["s2b5"]);
  await page.keyboard.press(`${MOD}+Enter`);
  await field(page).waitFor();
  await page.keyboard.type("abc");
  for (const key of ["Backspace", "ArrowLeft", "Delete", "Shift+Enter", `${MOD}+a`, `${MOD}+c`])
    await page.keyboard.press(key);
  await page.keyboard.press(`${MOD}+v`);
  await page.keyboard.press(`${MOD}+z`);
  await page.keyboard.type("Delete");
  expect(await page.evaluate(() => leinwand.deck())).toEqual(before);
  expect(await page.evaluate(() => leinwand.editing())).toBeNull();

  await page.keyboard.press("Escape");
  expect(await field(page).count()).toBe(0);
  expect(await selected(page)).toEqual(["s2b5"]);
  await page.keyboard.press("Delete");
  expect(await page.locator('[data-block="s2b5"]').count()).toBe(0);
  await page.close();
});

test("a click elsewhere closes the field and keeps what was written", async () => {
  const page = await open();
  await pick(page, ["s2b1"]);
  await page.getByRole("button", { name: "Ask an agent" }).click();
  await field(page).waitFor();
  await page.keyboard.type("make these match");
  await pick(page, ["s2b5"]);
  expect(await field(page).count()).toBe(0);
  expect(await selected(page)).toEqual(["s2b5"]);
  await page.keyboard.press(`${MOD}+Enter`);
  expect(await field(page).inputValue()).toBe("make these match");
  await page.close();
});

test("the field and the bar at the selection never lie on each other", async () => {
  const page = await open();
  for (const id of ["s2b1", "s2b3", "s2b6"]) {
    for (const height of [900, 560]) {
      await page.setViewportSize({ width: 1200, height });
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => setTimeout(done))),
      );
      await pick(page, [id]);
      await page.keyboard.press(`${MOD}+Enter`);
      const placed = async () => {
        const bar = await page.locator(".bar").boundingBox();
        const note = await page.locator(".note-field").boundingBox();
        if (!bar || !note) return "one of them is not shown";
        const isApart = note.y >= bar.y + bar.height || note.y + note.height <= bar.y;
        return isApart && note.y + note.height <= height ? "apart" : "on each other";
      };
      await expect.poll(placed, { message: `${id} at ${height}` }).toBe("apart");
      await page.keyboard.press("Escape");
    }
  }
  await page.close();
});

test("closing a note that no agent has taken takes it back", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  await pick(page, ["s2b1"]);
  await page.keyboard.press(`${MOD}+Enter`);
  await page.keyboard.type("Not this after all");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Close this note" }).click();
  await page.waitForFunction(() => leinwand.waiting() === 0);
  expect(await page.evaluate(() => leinwand.notes())).toEqual([]);
  expect(await agent(deck, "notes", { wait: 0 })).toEqual({ note: null });
  await page.close();
});

test("a mark catches no press, and is gone after a few seconds", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  await agent(deck, "change", { base: 0, ops: [newColor("s2b1")] });
  await marks(page).waitFor();
  const { x, y } = await centreOf(page, "s2b1");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 5 });
  await page.mouse.up();
  expect((await boxOf(page, "s2b1")).x).toBeGreaterThan(120);
  await expect.poll(() => marks(page).count(), { timeout: 8000 }).toBe(0);
  await page.close();
}, 20_000);

test("a note written while the connection is down shows at once and goes out later", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  await wireOf(page).cut();
  await page.waitForFunction(() => !leinwand.isOnline());
  await write(page, ["s2b1"], "shorter");
  expect(await cards(page).count()).toBe(1);
  expect(await line(page).innerText()).toContain("The connection is down");
  wireOf(page).mend();
  await page.waitForFunction(() => leinwand.isOnline() && leinwand.waiting() === 0);
  expect((await agent(deck, "notes", { wait: 5 })).note.text).toBe("shorter");
  expect(await cards(page).count()).toBe(1);
  await page.close();
});

test("the others show as chips, and leave when they go", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  const chips = page.locator(".people li");
  expect(await chips.count()).toBe(0);
  const other = await open({ deck });
  await agent(deck, "notes", { wait: 0 });
  await expect.poll(() => chips.allInnerTexts()).toEqual(["A person", "Test agent"]);
  await other.close();
  await expect.poll(() => chips.allInnerTexts()).toEqual(["Test agent"]);
  await page.close();
});
