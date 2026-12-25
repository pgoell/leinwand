import type { Box } from "../../deck/index.js";
import { blockIds, type Placed, type Session } from "../../session/index.ts";
import type { View } from "../canvas/index.tsx";
import { fitText } from "../text/index.tsx";
import { type Handle, resize } from "./resize.ts";
import { type Guide, move, type Snap, targetsOf } from "./snap.ts";

export type Point = { x: number; y: number };
export type Keys = { shift: boolean; alt: boolean };
/** What a drag draws on the slide besides the blocks. */
export type Trace = { guides: Guide[]; frame?: Box };

/** One drag from the third pixel to the release. `to` is called again when a key or the camera changes. */
export type Drag = {
  kind: "move" | "resize" | "frame";
  cursor: string;
  to(point: Point, keys: Keys): Trace;
  drop(): void;
  cancel(): void;
};

const SNAP_REACH = 6;

const placedOn = (session: Session) => {
  const slide = session.deck().slides[session.openSlide() ?? ""];
  return slide ? blockIds(slide).map((id) => [id, slide.blocks[id] as Placed] as const) : [];
};

/** The cursor of a handle. */
export function cursorOf({ x, y }: Handle) {
  if (x === 0) return "ns-resize";
  if (y === 0) return "ew-resize";
  return x === y ? "nwse-resize" : "nesw-resize";
}

type Change = (
  boxes: Record<string, Box>,
  way: Point,
  keys: Keys,
  snap: Snap | undefined,
) => { boxes: Record<string, Box>; guides: Guide[] };

function boxDrag(
  session: Session,
  view: View,
  start: Point,
  change: Change,
): Pick<Drag, "to" | "drop" | "cancel"> {
  const chosen = new Set(session.selection());
  const placed = placedOn(session);
  const boxes = Object.fromEntries(
    placed
      .filter(([id, block]) => chosen.has(id) && !block.locked)
      .map(([id, { box }]) => [id, box]),
  );
  const others = placed.filter(([id]) => !Object.hasOwn(boxes, id)).map(([, { box }]) => box);
  const targets = targetsOf(session.deck().size, others);
  let latest: Record<string, Box> = {};
  return {
    to(point, keys) {
      if (Object.keys(boxes).length === 0) return { guides: [] };
      const way = { x: point.x - start.x, y: point.y - start.y };
      const snap = keys.alt ? undefined : { targets, reach: SNAP_REACH / view.scale() };
      const next = change(boxes, way, keys, snap);
      latest = next.boxes;
      session.setPreview(structuredClone(latest));
      return { guides: next.guides };
    },
    drop() {
      session.commit(
        Object.entries(latest).map(([id, value]) => ({ t: "set", id, path: "box", value })),
      );
      session.setPreview(null);
      fitText(session, Object.keys(latest));
    },
    cancel: () => session.setPreview(null),
  };
}

/** Moves the selected blocks. */
export const moveDrag = (session: Session, view: View, start: Point): Drag => ({
  kind: "move",
  cursor: "move",
  ...boxDrag(session, view, start, (boxes, way, { shift }, snap) =>
    move(boxes, way, { straight: shift, snap }),
  ),
});

/** Resizes the selected blocks. A picture among them keeps its shape at the corners, as Shift does for all. */
export function resizeDrag(session: Session, view: View, start: Point, handle: Handle): Drag {
  const chosen = new Set(session.selection());
  const picture = placedOn(session).some(
    ([id, { content }]) => chosen.has(id) && content.type === "image",
  );
  const holds = picture && handle.x !== 0 && handle.y !== 0;
  return {
    kind: "resize",
    cursor: cursorOf(handle),
    ...boxDrag(session, view, start, (boxes, way, { shift }, snap) =>
      resize(boxes, handle, way, { keepRatio: shift || holds, snap }),
    ),
  };
}

const touches = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Draws a frame and selects what it touches.
 *
 * @param kept the blocks that stay selected whatever the frame touches
 * @param before the selection to go back to
 */
export function frameDrag(session: Session, start: Point, kept: string[], before: string[]): Drag {
  const placed = placedOn(session);
  return {
    kind: "frame",
    cursor: "default",
    to({ x, y }) {
      const frame = {
        x: Math.min(x, start.x),
        y: Math.min(y, start.y),
        w: Math.abs(x - start.x),
        h: Math.abs(y - start.y),
      };
      const touched = placed.filter(([, { box }]) => touches(box, frame)).map(([id]) => id);
      const next = [...new Set([...kept, ...touched])];
      if (next.join() !== session.selection().join()) session.select(next);
      return { guides: [], frame };
    },
    drop() {},
    cancel: () => session.select(before),
  };
}
