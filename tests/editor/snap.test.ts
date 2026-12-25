import { expect, test } from "vitest";
import { bounds, move, nearest, targetsOf } from "../../src/editor/gestures/snap.ts";

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const slide = { w: 1920, h: 1080 };
const snapTo = (...others: ReturnType<typeof box>[]) => ({
  targets: targetsOf(slide, others),
  reach: 6,
});

test("the nearest line wins, and one out of reach counts for nothing", () => {
  const lines = [100, 109].map((at) => ({ at, from: 0, to: 1 }));
  expect(nearest(lines, [105], 6)).toBe(4);
  expect(nearest(lines, [104], 6)).toBe(-4);
  expect(nearest(lines, [106], 6)).toBe(3);
  expect(nearest(lines, [116], 6)).toBeNull();
});

test("each edge and the centre of the moving box snaps to another box", () => {
  const snap = snapTo(box(500, 300, 200, 100));
  const boxes = { a: box(0, 700, 60, 40) };
  const xAfter = (way: number) => move(boxes, { x: way, y: 0 }, { snap }).boxes.a?.x;
  expect(xAfter(496)).toBe(500);
  expect(xAfter(443)).toBe(440);
  expect(xAfter(567)).toBe(570);
  expect(xAfter(644)).toBe(640);
  expect(xAfter(520)).toBe(520);
});

test("a box snaps to the centre of the slide on both axes", () => {
  const { boxes, guides } = move(
    { a: box(0, 0, 200, 100) },
    { x: 857, y: 494 },
    { snap: snapTo() },
  );
  expect(boxes.a).toEqual(box(860, 490, 200, 100));
  expect(guides).toEqual([
    { axis: "x", at: 960, from: 0, to: 1080 },
    { axis: "y", at: 540, from: 0, to: 1920 },
  ]);
});

test("a guide joins every box that shares its line", () => {
  const snap = snapTo(box(300, 100, 100, 100), box(300, 800, 70, 50));
  const { guides } = move({ a: box(0, 400, 90, 90) }, { x: 302, y: 0 }, { snap });
  expect(guides).toEqual([{ axis: "x", at: 300, from: 100, to: 850 }]);
});

test("without a snap the box follows the pointer to the pixel and draws no guide", () => {
  const { boxes, guides } = move({ a: box(0, 0, 200, 100) }, { x: 857.4, y: 494.6 }, {});
  expect(boxes.a).toEqual(box(857, 495, 200, 100));
  expect(guides).toEqual([]);
});

test("a straight move stays on the longer axis and does not snap off it", () => {
  const snap = snapTo(box(500, 303, 200, 100));
  const { boxes } = move({ a: box(0, 300, 60, 40) }, { x: 200, y: 150 }, { straight: true, snap });
  expect(boxes.a).toEqual(box(200, 300, 60, 40));
});

test("several boxes move as one and snap by the box around them", () => {
  const snap = snapTo(box(1000, 900, 100, 100));
  const group = { a: box(100, 100, 100, 100), b: box(250, 180, 50, 50) };
  const { boxes } = move(group, { x: 697, y: 0 }, { snap });
  expect(boxes).toEqual({ a: box(800, 100, 100, 100), b: box(950, 180, 50, 50) });
  expect(bounds(Object.values(boxes))).toEqual(box(800, 100, 200, 130));
});
