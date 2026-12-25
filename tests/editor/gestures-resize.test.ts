import { expect, test } from "vitest";
import { resize } from "../../src/editor/gestures/resize.ts";
import { targetsOf } from "../../src/editor/gestures/snap.ts";

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const one = { a: box(100, 100, 200, 100) };
const SE = { x: 1, y: 1 } as const;
const NW = { x: -1, y: -1 } as const;
const E = { x: 1, y: 0 } as const;
const N = { x: 0, y: -1 } as const;

test("a corner moves its two edges and leaves the others", () => {
  expect(resize(one, SE, { x: 30, y: 20 }, {}).boxes.a).toEqual(box(100, 100, 230, 120));
  expect(resize(one, NW, { x: 30, y: 20 }, {}).boxes.a).toEqual(box(130, 120, 170, 80));
});

test("a side moves one edge", () => {
  expect(resize(one, E, { x: 30, y: 20 }, {}).boxes.a).toEqual(box(100, 100, 230, 100));
  expect(resize(one, N, { x: 30, y: 20 }, {}).boxes.a).toEqual(box(100, 120, 200, 80));
});

test("nothing flips or gets smaller than 8", () => {
  expect(resize(one, SE, { x: -900, y: -900 }, {}).boxes.a).toEqual(box(100, 100, 8, 8));
  expect(resize(one, NW, { x: 900, y: 900 }, {}).boxes.a).toEqual(box(292, 192, 8, 8));
  const kept = resize(one, SE, { x: -900, y: -900 }, { keepRatio: true }).boxes.a;
  expect(kept).toEqual(box(100, 100, 16, 8));
});

test("a box that is flat already can still get wider", () => {
  const line = { a: box(100, 100, 200, 0) };
  expect(resize(line, SE, { x: 50, y: 40 }, {}).boxes.a).toEqual(box(100, 100, 250, 0));
});

test("a kept shape grows with the axis that is pulled further", () => {
  const options = { keepRatio: true };
  expect(resize(one, SE, { x: 100, y: 10 }, options).boxes.a).toEqual(box(100, 100, 300, 150));
  expect(resize(one, SE, { x: 10, y: 100 }, options).boxes.a).toEqual(box(100, 100, 400, 200));
  expect(resize(one, E, { x: 100, y: 0 }, options).boxes.a).toEqual(box(100, 75, 300, 150));
});

test("several boxes scale together, and boxes that touch still touch", () => {
  const boxes = { a: box(0, 0, 100, 100), b: box(100, 0, 33, 100), c: box(133, 50, 67, 50) };
  const { boxes: next } = resize(boxes, SE, { x: 101, y: 100 }, {});
  const { a, b, c } = next;
  expect((a?.x ?? 0) + (a?.w ?? 0)).toBe(b?.x);
  expect((b?.x ?? 0) + (b?.w ?? 0)).toBe(c?.x);
  expect((c?.x ?? 0) + (c?.w ?? 0)).toBe(301);
  expect(c).toMatchObject({ y: 100, h: 100 });
});

test("the smallest of several boxes stops them all at 8", () => {
  const boxes = { a: box(0, 0, 100, 100), b: box(100, 0, 20, 100) };
  expect(resize(boxes, E, { x: -500, y: 0 }, {}).boxes.b?.w).toBe(8);
});

test("a dragged edge snaps and shows its guide, and the still edges do not", () => {
  const snap = { targets: targetsOf({ w: 1920, h: 1080 }, [box(400, 100, 50, 400)]), reach: 6 };
  const { boxes, guides } = resize(one, SE, { x: 96, y: 33 }, { snap });
  expect(boxes.a).toEqual(box(100, 100, 300, 133));
  expect(guides).toEqual([{ axis: "x", at: 400, from: 100, to: 500 }]);
});

test("a kept shape stays kept when an edge snaps", () => {
  const snap = { targets: targetsOf({ w: 1920, h: 1080 }, [box(400, 700, 50, 40)]), reach: 6 };
  const { boxes } = resize(one, SE, { x: 96, y: 0 }, { snap, keepRatio: true });
  expect(boxes.a).toEqual(box(100, 100, 300, 150));
});
