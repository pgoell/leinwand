import type { Page } from "playwright";
import { expect, test } from "vitest";
import type { Session } from "../../../src/session/index.ts";
import { app, boxOf, centreOf, freshDeck, wireOf } from "../app.ts";

declare const leinwand: Session;

const { open, agent, url } = app();

async function drag(page: Page, id: string, by: { x: number; y: number }) {
  const from = await centreOf(page, id);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.keyboard.down("Alt");
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 6 });
  await page.keyboard.up("Alt");
  await page.mouse.up();
}
const saved = (page: Page) => page.waitForFunction(() => leinwand.waiting() === 0);

test("what a person changes is there after a reload, and in a second window at once", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  const other = await open({ deck });
  await drag(page, "s2b1", { x: 60, y: 30 });
  const moved = await boxOf(page, "s2b1");
  expect(moved.x).toBeGreaterThan(120);
  await expect.poll(() => boxOf(other, "s2b1")).toEqual(moved);

  await saved(page);
  await page.reload();
  await page.waitForSelector('[data-block="s2b1"]');
  expect(await boxOf(page, "s2b1")).toEqual(moved);
  await page.close();
  await other.close();
});

test("an agent's change shows in the browser without a reload", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  const ops = [{ t: "set", id: "s2b1", path: "content/color", value: "#e4572e" }];
  expect(await agent(deck, "change", { base: 0, ops })).toEqual({ version: 1, refused: [] });
  await expect
    .poll(() =>
      page.locator('[data-block="s2b1"] .text').evaluate((text) => getComputedStyle(text).color),
    )
    .toBe("rgb(228, 87, 46)");
  expect(
    await page.evaluate(() => leinwand.people().map(({ name, kind }) => [name, kind])),
  ).toEqual([["Test agent", "agent"]]);
  await page.close();
});

test("editing goes on while the connection is down, and what waited is sent when it is back", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  await wireOf(page).cut();
  await page.waitForFunction(() => !leinwand.isOnline());
  await drag(page, "s2b1", { x: 60, y: 30 });
  await drag(page, "s2b5", { x: 20, y: 40 });
  const moved = await boxOf(page, "s2b1");
  expect(moved.x).toBeGreaterThan(120);
  expect(await page.evaluate(() => leinwand.waiting())).toBe(2);
  expect((await agent(deck, "deck")).slides.s2.blocks.s2b1.box.x).toBe(120);

  wireOf(page).mend();
  await saved(page);
  expect(await page.evaluate(() => leinwand.isOnline())).toBe(true);
  expect((await agent(deck, "deck")).slides.s2.blocks.s2b1.box).toEqual(moved);
  expect(await page.evaluate(() => leinwand.notices())).toEqual([]);
  await page.close();
});

test("a change made offline over one that someone else made meanwhile is refused and shown", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  await wireOf(page).cut();
  await page.waitForFunction(() => !leinwand.isOnline());
  await drag(page, "s2b1", { x: 60, y: 30 });
  const theirs = { x: 300, y: 300, w: 1400, h: 120 };
  await agent(deck, "change", {
    base: 0,
    ops: [{ t: "set", id: "s2b1", path: "box", value: theirs }],
  });

  wireOf(page).mend();
  await saved(page);
  expect(await boxOf(page, "s2b1")).toEqual(theirs);
  const notices = await page.evaluate(() => leinwand.notices().map(({ text }) => text));
  expect(notices).toEqual(["A change did not land. Test agent changed the same thing first."]);
  await page.close();
});

test("the socket refuses another site", async () => {
  const live = url("live?deck=sample").replace("http", "ws");
  const closed = (origin?: string) =>
    new Promise<string>((resolve) => {
      const socket = new WebSocket(live, origin ? ({ headers: { origin } } as never) : undefined);
      socket.onopen = () => {
        socket.close();
        resolve("open");
      };
      socket.onerror = () => resolve("refused");
    });
  expect(await closed("https://example.com")).toBe("refused");
  expect(await closed()).toBe("open");
});

test("a second window shows which block the first is typing in, and is told in plain words when its change to it is refused", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  const other = await open({ deck });
  const title = await centreOf(page, "s2b1");
  await page.mouse.dblclick(title.x, title.y);
  await other.waitForSelector('[data-held="s2b1"]');
  expect(await other.locator('[data-held="s2b1"]').innerText()).toBe("A person");

  await drag(other, "s2b1", { x: 60, y: 30 });
  await other.waitForFunction(() => leinwand.notices().length > 0);
  expect(await other.evaluate(() => leinwand.notices().map(({ text }) => text))).toEqual([
    "A change did not land. A person is typing in or moving it right now.",
  ]);
  expect((await boxOf(other, "s2b1")).x).toBe(120);

  await page.keyboard.press("Escape");
  await expect.poll(() => other.locator("[data-held]").count()).toBe(0);
  await page.close();
  await other.close();
});

test("another site cannot take a person's note", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  const title = await centreOf(page, "s2b1");
  await page.mouse.click(title.x, title.y);
  await page.evaluate(() => leinwand.ask("Shorter"));
  await saved(page);
  const take = (headers: Record<string, string>, method = "POST") =>
    fetch(url(method === "POST" ? "agent/notes" : `agent/notes?deck=${deck}&actor=x&wait=0`), {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(method === "POST" && { body: JSON.stringify({ deck, actor: "x", wait: 0 }) }),
    });
  expect((await take({ origin: "https://example.com" })).status).toBe(403);
  expect((await take({}, "GET")).status).toBe(404);
  expect(await page.evaluate(() => leinwand.notes().map(({ state }) => state))).toEqual([
    "waiting",
  ]);
  expect((await agent(deck, "notes", { wait: 0 })).note.text).toBe("Shorter");
  await page.close();
});
