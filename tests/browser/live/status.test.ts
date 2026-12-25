import type { Page } from "playwright";
import { expect, test } from "vitest";
import type { Session } from "../../../src/session/index.ts";
import { app, centreOf, freshDeck, selected, wireOf } from "../app.ts";

declare const leinwand: Session;

const { open, agent } = app();

async function drag(page: Page, id: string, by: { x: number; y: number }) {
  const from = await centreOf(page, id);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.keyboard.down("Alt");
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 6 });
  await page.keyboard.up("Alt");
  await page.mouse.up();
}

test("nothing shows at first, then offline, waiting count, back online, and gone", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  await page.waitForFunction(() => leinwand.isOnline());

  expect(await page.locator(".status").count()).toBe(0);
  expect(await page.locator(".notice").count()).toBe(0);
  expect(await page.locator('[aria-live="polite"]').count()).toBeGreaterThan(0);

  await wireOf(page).cut();
  const chip = page.locator(".status");
  await chip.waitFor({ state: "visible" });
  expect(await chip.textContent()).toContain("Offline. Your changes are kept.");
  expect(await chip.textContent()).not.toContain("waiting");

  await drag(page, "s2b1", { x: 40, y: 20 });
  await expect.poll(() => chip.textContent()).toContain("1 change waiting");

  await drag(page, "s2b5", { x: 20, y: 20 });
  await drag(page, "s2b7", { x: 20, y: 20 });
  await expect.poll(() => chip.textContent()).toContain("3 changes waiting");

  const activeBeforeMend = await page.evaluate(() => document.activeElement?.tagName);
  wireOf(page).mend();
  await expect.poll(() => chip.textContent()).toContain("Back online");
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe(activeBeforeMend);

  await chip.waitFor({ state: "detached", timeout: 5000 });
  expect(await page.locator(".status").count()).toBe(0);
  await page.close();
});

test("a refused change shows a notice with its text, and the close button removes it", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  await page.waitForFunction(() => leinwand.isOnline());

  await wireOf(page).cut();
  await page.locator(".status").waitFor({ state: "visible" });
  await drag(page, "s2b1", { x: 60, y: 30 });
  expect(await selected(page)).toEqual(["s2b1"]);

  await agent(deck, "change", {
    base: 0,
    ops: [{ t: "set", id: "s2b1", path: "box", value: { x: 300, y: 300, w: 1400, h: 120 } }],
  });

  wireOf(page).mend();
  const notice = page.locator(".notice");
  await notice.waitFor({ state: "visible" });
  expect(await notice.textContent()).toContain(
    "A change did not land. Test agent changed the same thing first.",
  );

  await notice.locator('button[aria-label="Close"]').click();
  await notice.waitFor({ state: "detached" });
  expect(await page.evaluate(() => leinwand.notices())).toEqual([]);
  expect(await selected(page)).toEqual(["s2b1"]);
  await page.close();
});

test("at most four notices show, newest lowest, and older ones are dismissed", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  await page.waitForFunction(() => leinwand.isOnline());

  await wireOf(page).cut();
  await page.locator(".status").waitFor({ state: "visible" });

  const targets = ["s2b1", "s2b5", "s2b7", "s2b9", "s2b10"];
  for (const id of targets) {
    await drag(page, id, { x: 20, y: 15 });
  }

  for (const [index, id] of targets.entries()) {
    await agent(deck, "change", {
      actor: `agent-${index + 1}`,
      name: `Agent ${index + 1}`,
      base: index,
      ops: [
        {
          t: "set",
          id,
          path: "box",
          value: { x: 200 + index * 40, y: 200 + index * 40, w: 400, h: 80 },
        },
      ],
    });
  }

  wireOf(page).mend();
  await page.waitForFunction(() => leinwand.waiting() === 0);
  await expect.poll(() => page.locator(".notice").count()).toBe(4);
  expect(await page.evaluate(() => leinwand.notices().length)).toBe(4);

  const texts = await page.locator(".notice .notice-text").allTextContents();
  expect(texts.some((text) => text.includes("agent-1"))).toBe(false);
  expect(texts[0]).toContain("Agent 2");
  expect(texts[3]).toContain("Agent 5");

  const boxes = await page
    .locator(".notice")
    .evaluateAll((elements) => elements.map((el) => el.getBoundingClientRect().top));
  expect(boxes.length).toBe(4);
  expect(boxes[0] ?? 0).toBeLessThan(boxes[3] ?? 0);
  await page.close();
});
