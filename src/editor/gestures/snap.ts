import type { Box } from "../../deck/index.js";

/** A line that something can snap to, with the stretch along it that its box covers. */
type Line = { at: number; from: number; to: number };
/** `x` holds upright lines, by their x. `y` holds level ones, by their y. */
export type Targets = { x: Line[]; y: Line[] };
/** A line to draw because an edge or a centre lies on it, long enough to join the boxes that share it. */
export type Guide = Line & { axis: "x" | "y" };
/** What a drag snaps to, and from how far, in slide pixels. */
export type Snap = { targets: Targets; reach: number };

const ends = (start: number, size: number) => [start, start + size / 2, start + size];

/** The edges and centres of the slide and of boxes on it. */
export function targetsOf(slide: { w: number; h: number }, boxes: Box[]): Targets {
  const all = [{ x: 0, y: 0, ...slide }, ...boxes];
  return {
    x: all.flatMap(({ x, y, w, h }) => ends(x, w).map((at) => ({ at, from: y, to: y + h }))),
    y: all.flatMap(({ x, y, w, h }) => ends(y, h).map((at) => ({ at, from: x, to: x + w }))),
  };
}

/** The shortest way from one of the places to a line within reach, or null. */
export function nearest(lines: Line[], places: number[], reach: number): number | null {
  let best: number | null = null;
  for (const { at } of lines) {
    for (const place of places) {
      const way = at - place;
      if (Math.abs(way) <= reach && (best === null || Math.abs(way) < Math.abs(best))) best = way;
    }
  }
  return best;
}

/** Whole pixels put a centre at most this far off its line. */
const ROUNDING = 0.5;

/**
 * The lines that a box lies on.
 *
 * @param places the edges and centres of the box that may show a line
 */
export function guidesAt(
  targets: Targets,
  box: Box,
  places: { x: number[]; y: number[] },
): Guide[] {
  const along = {
    x: { from: box.y, to: box.y + box.h },
    y: { from: box.x, to: box.x + box.w },
  };
  return (["x", "y"] as const).flatMap((axis) => {
    const found = new Map<number, Guide>();
    for (const place of places[axis]) {
      const hits = targets[axis].filter(({ at }) => Math.abs(at - place) <= ROUNDING);
      const at = hits[0]?.at;
      if (at === undefined) continue;
      found.set(at, {
        axis,
        at,
        from: Math.min(along[axis].from, ...hits.map(({ from }) => from)),
        to: Math.max(along[axis].to, ...hits.map(({ to }) => to)),
      });
    }
    return [...found.values()];
  });
}

/** The smallest box around some boxes. */
export function bounds(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((box) => box.x + box.w)) - x,
    h: Math.max(...boxes.map((box) => box.y + box.h)) - y,
  };
}

/**
 * Moves boxes as one, to whole pixels.
 *
 * @param way how far the pointer has gone, in slide pixels
 * @param options `straight` keeps to the axis that the pointer has gone further on; no `snap`: no snapping
 */
export function move(
  boxes: Record<string, Box>,
  way: { x: number; y: number },
  { straight = false, snap }: { straight?: boolean; snap?: Snap | undefined },
): { boxes: Record<string, Box>; guides: Guide[] } {
  const group = bounds(Object.values(boxes));
  const level = Math.abs(way.x) >= Math.abs(way.y);
  const free = { x: !straight || level, y: !straight || !level };
  const places = {
    x: free.x ? ends(group.x, group.w) : [],
    y: free.y ? ends(group.y, group.h) : [],
  };
  const shift = (axis: "x" | "y") => {
    if (!free[axis]) return 0;
    if (!snap) return way[axis];
    const moved = places[axis].map((place) => place + way[axis]);
    return way[axis] + (nearest(snap.targets[axis], moved, snap.reach) ?? 0);
  };
  const by = { x: shift("x"), y: shift("y") };
  const moved = Object.fromEntries(
    Object.entries(boxes).map(([id, box]) => [
      id,
      {
        ...box,
        x: Math.round(box.x + by.x),
        y: Math.round(box.y + by.y),
        w: Math.round(box.w),
        h: Math.round(box.h),
      },
    ]),
  );
  if (!snap) return { boxes: moved, guides: [] };
  const landed = bounds(Object.values(moved));
  return {
    boxes: moved,
    guides: guidesAt(snap.targets, landed, {
      x: free.x ? ends(landed.x, landed.w) : [],
      y: free.y ? ends(landed.y, landed.h) : [],
    }),
  };
}
