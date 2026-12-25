import type { Box } from "../../deck/index.js";
import { bounds, type Guide, guidesAt, nearest, type Snap } from "./snap.ts";

/** Which edges a handle drags: -1 is left or top, 1 is right or bottom, 0 is neither. */
export type Handle = { x: -1 | 0 | 1; y: -1 | 0 | 1 };

const SMALLEST = 8;

type Axis = "x" | "y";
const AXES = ["x", "y"] as const;
const SIZE = { x: "w", y: "h" } as const;

/** One axis of a resize: `edge` follows the pointer and `anchor` stays where it is. */
function lever(boxes: Box[], group: Box, axis: Axis, grip: -1 | 0 | 1) {
  const start = group[axis];
  const size = group[SIZE[axis]];
  const anchor = start + (size * (1 - grip)) / 2;
  const edge = start + (size * (1 + grip)) / 2;
  return {
    axis,
    grip,
    anchor,
    edge,
    least: Math.max(...boxes.map((box) => Math.min(SMALLEST / box[SIZE[axis]], 1))),
    scaleTo: (place: number) => (size === 0 ? 1 : (place - anchor) / (edge - anchor)),
  };
}

type Lever = ReturnType<typeof lever>;
type Way = { x: number; y: number };

const snapped = (place: number, axis: Axis, snap: Snap | undefined) =>
  snap ? nearest(snap.targets[axis], [place], snap.reach) : null;

function freely(levers: Lever[], way: Way, snap: Snap | undefined): Way {
  const scale = { x: 1, y: 1 };
  for (const { axis, grip, edge, least, scaleTo } of levers) {
    if (grip === 0) continue;
    const place = edge + way[axis];
    scale[axis] = Math.max(scaleTo(place + (snapped(place, axis, snap) ?? 0)), least);
  }
  return scale;
}

function inProportion(levers: Lever[], way: Way, snap: Snap | undefined): Way {
  const pulled = levers.filter(({ grip }) => grip !== 0);
  const pull = Math.max(...pulled.map(({ axis, edge, scaleTo }) => scaleTo(edge + way[axis])));
  const [closest] = pulled
    .flatMap(({ axis, anchor, edge, scaleTo }) => {
      const place = anchor + (edge - anchor) * pull;
      const off = snapped(place, axis, snap);
      return off === null ? [] : [{ off: Math.abs(off), scale: scaleTo(place + off) }];
    })
    .sort((a, b) => a.off - b.off);
  const scale = Math.max(closest?.scale ?? pull, ...levers.map(({ least }) => least));
  return { x: scale, y: scale };
}

/**
 * Resizes boxes as one by a handle of the box around them, to whole pixels.
 * Nothing flips, and nothing gets smaller than 8 pixels.
 *
 * @param way how far the pointer has gone, in slide pixels
 * @param options `keepRatio` scales both axes alike; no `snap`: no snapping
 */
export function resize(
  boxes: Record<string, Box>,
  handle: Handle,
  way: Way,
  { keepRatio = false, snap }: { keepRatio?: boolean; snap?: Snap | undefined },
): { boxes: Record<string, Box>; guides: Guide[] } {
  const all = Object.values(boxes);
  const group = bounds(all);
  const levers = AXES.map((axis) => lever(all, group, axis, handle[axis]));
  const scale = (keepRatio ? inProportion : freely)(levers, way, snap);

  const resized = Object.fromEntries(
    Object.entries(boxes).map(([id, box]) => {
      const next = { ...box };
      for (const { axis, anchor } of levers) {
        const place = (at: number) => Math.round(anchor + (at - anchor) * scale[axis]);
        next[axis] = place(box[axis]);
        next[SIZE[axis]] = place(box[axis] + box[SIZE[axis]]) - next[axis];
      }
      return [id, next];
    }),
  );
  if (!snap) return { boxes: resized, guides: [] };
  const landed = bounds(Object.values(resized));
  const dragged = (axis: Axis) =>
    handle[axis] === 0 ? [] : [landed[axis] + (handle[axis] === 1 ? landed[SIZE[axis]] : 0)];
  return {
    boxes: resized,
    guides: guidesAt(snap.targets, landed, { x: dragged("x"), y: dragged("y") }),
  };
}
