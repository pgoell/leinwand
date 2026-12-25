import { expect, test } from "vitest";
import { app, boxOf, scaleOf, settled } from "../app.ts";

const { open } = app();

test("three slides lie side by side, and a click zooms into one", async () => {
  const page = await open({ slide: null });
  const slides = page.locator(".slide");
  expect(await slides.count()).toBe(3);
  const tops = await slides.evaluateAll((all) =>
    all.map((each) => each.getBoundingClientRect().top),
  );
  expect(new Set(tops.map(Math.round)).size).toBe(1);
  const before = await slides.nth(1).boundingBox();

  await page.click('[data-slide="s2"]');
  await page.waitForSelector('[data-slide="s2"].open');
  await settled(page);
  const after = await slides.nth(1).boundingBox();
  expect(after?.width).toBeGreaterThan((before?.width ?? 0) * 2);
  expect(after?.x).toBeGreaterThan(0);
  expect((after?.x ?? 0) + (after?.width ?? 0)).toBeLessThan(1600);
  await page.close();
});

test("a block is drawn where the deck says, at the camera's scale", async () => {
  const page = await open();
  expect(await boxOf(page, "s2b1")).toEqual({ x: 120, y: 90, w: 1400, h: 120 });
  const rect = await page.locator('[data-block="s2b1"]').boundingBox();
  expect((rect?.width ?? 0) / (await scaleOf(page))).toBeCloseTo(1400, 0);
  await page.close();
});

test("one notch of a mouse wheel with Ctrl zooms by a fifth, around the pointer", async () => {
  const page = await open();
  const before = await scaleOf(page);
  const block = await page.locator('[data-block="s2b5"]').boundingBox();
  await page.mouse.move(block?.x ?? 0, block?.y ?? 0);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, -120);
  await page.keyboard.up("Control");
  await expect.poll(async () => (await scaleOf(page)) / before).toBeCloseTo(Math.exp(0.2), 2);
  const after = await page.locator('[data-block="s2b5"]').boundingBox();
  expect(after?.x).toBeCloseTo(block?.x ?? 0, 0);
  expect(after?.y).toBeCloseTo(block?.y ?? 0, 0);
  await page.close();
});

test("a request from another site is refused", async () => {
  const page = await open({ slide: null });
  const url = new URL(page.url());
  const foreign = await fetch(`${url.origin}/deck`, { headers: { origin: "https://example.com" } });
  expect(foreign.status).toBe(403);
  const sandboxed = await fetch(`${url.origin}/deck`, { headers: { origin: "null" } });
  expect(sandboxed.status).toBe(403);
  const own = await fetch(`${url.origin}/deck`);
  expect(own.status).toBe(200);
  await page.close();
});
