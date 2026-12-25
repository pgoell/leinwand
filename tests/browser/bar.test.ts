import type { Page } from "playwright";
import { expect, test } from "vitest";
import type { Content, Session, ShapeContent, TextContent } from "../../src/session/index.ts";
import { app } from "./app.ts";

declare global {
  interface Window {
    leinwand: Session;
  }
}

const { open } = app();

const selectBlocks = (page: Page, ids: string[]) =>
  page.evaluate((blockIds) => window.leinwand.select(blockIds), ids);

const undo = (page: Page) => page.evaluate(() => window.leinwand.undo());

async function contentOf<T extends Content>(
  page: Page,
  slideId: string,
  blockId: string,
): Promise<T> {
  const content = await page.evaluate(
    ([slide, block]) => {
      const found = window.leinwand.deck().slides[slide ?? ""]?.blocks[block ?? ""]?.content;
      return found ? structuredClone(found) : null;
    },
    [slideId, blockId],
  );
  if (!content) throw new Error(`Missing block ${slideId}/${blockId}`);
  return content as T;
}

async function clickControl(page: Page, label: string) {
  const button = page.locator(`.bar button[aria-label="${label}"]`);
  await button.waitFor({ state: "visible" });
  const box = await button.boundingBox();
  if (!box) throw new Error(`No visible button ${label}`);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

test("bar is gone with no selection and hidden during a drag preview", async () => {
  const page = await open();
  expect(await page.locator(".bar").count()).toBe(0);

  await selectBlocks(page, ["s2b2"]);
  await page.waitForSelector(".bar");
  expect(await page.locator(".bar").count()).toBe(1);

  await page.evaluate(() =>
    window.leinwand.setPreview({ s2b2: { x: 140, y: 320, w: 520, h: 560 } }),
  );
  await page.waitForSelector(".bar", { state: "detached" });

  await page.evaluate(() => window.leinwand.setPreview(null));
  await page.waitForSelector(".bar");

  await selectBlocks(page, []);
  await page.waitForSelector(".bar", { state: "detached" });
  await page.close();
});

test("bar sits above a middle selection and below a selection at the top of the slide", async () => {
  const page = await open();
  await selectBlocks(page, ["s2b2"]);
  await page.waitForSelector(".bar");

  const blockBox = await page.locator('[data-block="s2b2"]').boundingBox();
  const barBox = await page.locator(".bar").boundingBox();
  if (!blockBox || !barBox) throw new Error("Missing bounding box");

  expect(barBox.y + barBox.height).toBeLessThanOrEqual(blockBox.y - 10);
  expect(barBox.y).toBeGreaterThanOrEqual(64);
  expect(barBox.x).toBeGreaterThanOrEqual(0);
  expect(barBox.x + barBox.width).toBeLessThanOrEqual(1600);
  await page.close();

  const topPage = await open({ slide: "s1" });
  await selectBlocks(topPage, ["s1b1"]);
  await topPage.waitForSelector(".bar");

  const topBlockBox = await topPage.locator('[data-block="s1b1"]').boundingBox();
  const topBarBox = await topPage.locator(".bar").boundingBox();
  if (!topBlockBox || !topBarBox) throw new Error("Missing bounding box on s1");

  expect(topBarBox.y).toBeGreaterThanOrEqual(topBlockBox.y + topBlockBox.height + 10);
  expect(topBarBox.y + topBarBox.height).toBeLessThanOrEqual(900);
  await topPage.close();
});

test("only the order and action buttons show for a picture", async () => {
  const page = await open({ slide: "s3" });
  await selectBlocks(page, ["s3b3"]);
  await page.waitForSelector(".bar");

  const labels = await page
    .locator(".bar button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  expect(labels).toEqual(["Bring to front", "Send to back", "Duplicate", "Delete"]);

  const titles = await page
    .locator(".bar button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("title")));
  expect(titles).toEqual(labels);
  await page.close();
});

test("changing shape fill updates deck and style, and undo restores it in one step", async () => {
  const page = await open();
  await selectBlocks(page, ["s2b2"]);
  await page.waitForSelector(".bar");

  const before = await contentOf<ShapeContent>(page, "s2", "s2b2");
  await clickControl(page, "Fill");
  expect(await page.locator('.bar button[aria-label="No fill"]').count()).toBe(0);
  await clickControl(page, "#2f6fed");

  expect((await contentOf<ShapeContent>(page, "s2", "s2b2")).fill).toBe("#2f6fed");
  const bg = await page
    .locator('[data-block="s2b2"]')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe("rgb(47, 111, 237)");

  await undo(page);
  expect((await contentOf<ShapeContent>(page, "s2", "s2b2")).fill).toBe(before.fill);
  await page.close();
});

test("setting and clearing text fill commits one step each and undoes cleanly", async () => {
  const page = await open();
  await selectBlocks(page, ["s2b5"]);
  await page.waitForSelector(".bar");

  await clickControl(page, "Fill");
  await clickControl(page, "#fbf3e4");
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).fill).toBe("#fbf3e4");
  const bg = await page
    .locator('[data-block="s2b5"]')
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg).toBe("rgb(251, 243, 228)");

  await clickControl(page, "Fill");
  await clickControl(page, "No fill");
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).fill).toBeUndefined();

  await undo(page);
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).fill).toBe("#fbf3e4");

  await undo(page);
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).fill).toBeUndefined();
  await page.close();
});

test("custom colour input commits on change, not on input, and undoes in one step", async () => {
  const page = await open();
  await selectBlocks(page, ["s2b2"]);
  await page.waitForSelector(".bar");

  await clickControl(page, "Fill");
  const input = page.locator('.bar input[type="color"]');
  await input.waitFor({ state: "visible" });

  await input.evaluate((el) => {
    const colorInput = el as HTMLInputElement;
    colorInput.value = "#112233";
    colorInput.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect((await contentOf<ShapeContent>(page, "s2", "s2b2")).fill).toBe("#fbf3e4");

  await input.evaluate((el) => {
    const colorInput = el as HTMLInputElement;
    colorInput.value = "#336699";
    colorInput.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect((await contentOf<ShapeContent>(page, "s2", "s2b2")).fill).toBe("#336699");

  await undo(page);
  expect((await contentOf<ShapeContent>(page, "s2", "s2b2")).fill).toBe("#fbf3e4");
  await page.close();
});

test("changing text colour updates deck and computed color, and undoes in one step", async () => {
  const page = await open();
  await selectBlocks(page, ["s2b5"]);
  await page.waitForSelector(".bar");

  const before = (await contentOf<TextContent>(page, "s2", "s2b5")).color;
  await clickControl(page, "Text colour");
  await clickControl(page, "#e4572e");

  expect((await contentOf<TextContent>(page, "s2", "s2b5")).color).toBe("#e4572e");
  const color = await page
    .locator('[data-block="s2b5"] .text')
    .evaluate((el) => getComputedStyle(el).color);
  expect(color).toBe("rgb(228, 87, 46)");

  await undo(page);
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).color).toBe(before);
  await page.close();
});

test("stepping font size larger and smaller updates deck and style, and undoes per click", async () => {
  const page = await open();
  await selectBlocks(page, ["s2b5"]);
  await page.waitForSelector(".bar");

  expect(await page.locator(".bar-size").textContent()).toBe("44");

  await clickControl(page, "Larger text");
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).size).toBe(48);
  expect(await page.locator(".bar-size").textContent()).toBe("48");
  const larger = await page
    .locator('[data-block="s2b5"] .text')
    .evaluate((el) => getComputedStyle(el).fontSize);
  expect(larger).toBe("48px");

  await clickControl(page, "Smaller text");
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).size).toBe(40);
  expect(await page.locator(".bar-size").textContent()).toBe("40");

  await undo(page);
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).size).toBe(48);

  await undo(page);
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).size).toBe(44);
  await page.close();
});

test("changing alignment marks the active button and undoes in one step", async () => {
  const page = await open();
  await selectBlocks(page, ["s2b5"]);
  await page.waitForSelector(".bar");

  expect(
    await page
      .locator('.bar button[aria-label="Align left"]')
      .evaluate((el) => el.classList.contains("on")),
  ).toBe(true);

  await clickControl(page, "Align centre");
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).align).toBe("center");
  expect(
    await page
      .locator('.bar button[aria-label="Align centre"]')
      .evaluate((el) => el.classList.contains("on")),
  ).toBe(true);
  const align = await page
    .locator('[data-block="s2b5"] .text')
    .evaluate((el) => getComputedStyle(el).textAlign);
  expect(align).toBe("center");

  await clickControl(page, "Align right");
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).align).toBe("right");

  await undo(page);
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).align).toBe("center");

  await undo(page);
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).align).toBe("left");
  await page.close();
});

test("mixed selection shows first available value and updates all applicable blocks in one undo", async () => {
  const page = await open();
  await selectBlocks(page, ["s2b5", "s2b2", "s2b6"]);
  await page.waitForSelector(".bar");

  expect(await page.locator(".bar-size").textContent()).toBe("44");

  await clickControl(page, "Fill");
  await clickControl(page, "#2a9d8f");

  expect((await contentOf<TextContent>(page, "s2", "s2b5")).fill).toBe("#2a9d8f");
  expect((await contentOf<ShapeContent>(page, "s2", "s2b2")).fill).toBe("#2a9d8f");
  expect((await contentOf<TextContent>(page, "s2", "s2b6")).fill).toBe("#2a9d8f");

  await undo(page);
  expect((await contentOf<TextContent>(page, "s2", "s2b5")).fill).toBeUndefined();
  expect((await contentOf<ShapeContent>(page, "s2", "s2b2")).fill).toBe("#fbf3e4");
  expect((await contentOf<TextContent>(page, "s2", "s2b6")).fill).toBeUndefined();
  await page.close();
});

test("all expected text bar buttons have matching aria-label and title", async () => {
  const page = await open();
  await selectBlocks(page, ["s2b5"]);
  await page.waitForSelector(".bar");

  const labels = await page
    .locator(".bar button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  expect(labels).toEqual([
    "Fill",
    "Text colour",
    "Smaller text",
    "Larger text",
    "Align left",
    "Align centre",
    "Align right",
    "Bold",
    "Italic",
    "Bullets",
    "Numbers",
    "Bring to front",
    "Send to back",
    "Duplicate",
    "Delete",
  ]);
  const titles = await page
    .locator(".bar button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("title")));
  expect(titles).toEqual(labels);
  await page.close();
});

test("clicking a bar button preserves focus and text selection in an editable box", async () => {
  const page = await open();
  await selectBlocks(page, ["s2b5"]);
  await page.waitForSelector(".bar");

  const marked = await page.evaluate(() => {
    const editable = document.querySelector('[data-block="s2b5"] .text') as HTMLElement;
    editable.setAttribute("contenteditable", "true");
    editable.focus();
    const paragraph = editable.querySelector("p");
    const textNode = paragraph?.firstChild;
    if (!textNode) throw new Error("Missing text node");
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, 3);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
    return sel?.toString() ?? "";
  });
  expect(marked).toBe("New");

  await clickControl(page, "Align centre");

  const after = await page.evaluate(() => {
    const editable = document.querySelector('[data-block="s2b5"] .text');
    return {
      stillFocused: document.activeElement === editable,
      selectedText: window.getSelection()?.toString() ?? "",
    };
  });
  expect(after).toEqual({ stillFocused: true, selectedText: "New" });

  await undo(page);
  await page.close();
});
