import { batch } from "solid-js";
import type { Box, Deck } from "../../deck/index.js";
import {
  blockIds,
  type Content,
  freshId,
  isPlaced,
  type Placed,
  type Session,
} from "../../session/index.ts";
import { arrange, keysAfter } from "./order.ts";

/** A block that is not on a slide yet. */
export type Loose = { box: Box; content: Content };

const STEP = 24;

const slideAt = (session: Session) => session.deck().slides[session.openSlide() ?? ""];

const shifted = (box: Box, by: number): Box => ({ ...box, x: box.x + by, y: box.y + by });

const sameBox = (a: Box, b: Box) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** The selected blocks with their ids, from the back to the front. */
export function selectedBlocks(session: Session): [string, Placed][] {
  const slide = slideAt(session);
  if (!slide) return [];
  const chosen = new Set(session.selection());
  return blockIds(slide)
    .filter((id) => chosen.has(id))
    .map((id) => [id, slide.blocks[id] as Placed]);
}

/** A box of this size in the middle of a slide. */
export const centred = ({ size }: Deck, w: number, h: number): Box => ({
  x: Math.round((size.w - w) / 2),
  y: Math.round((size.h - h) / 2),
  w,
  h,
});

/**
 * Adds blocks in front of a slide's others and selects them. Where one would
 * exactly cover a block that is there, all move down and right until none does.
 *
 * @returns the new ids, none if the slide is gone
 */
export function place(session: Session, slideId: string, loose: Loose[]): string[] {
  const slide = session.deck().slides[slideId];
  if (!slide || loose.length === 0) return [];
  const there = Object.values(slide.blocks);
  let by = 0;
  const covers = ({ box }: Loose) =>
    there.some((block) => isPlaced(block) && sameBox(block.box, shifted(box, by)));
  while (loose.some(covers)) by += STEP;

  const top =
    there
      .map(({ order }) => order)
      .sort()
      .at(-1) ?? "a0";
  const orders = keysAfter(top, loose.length);
  const ids = loose.map(freshId);
  return batch(() => {
    const refused = session.commit(
      loose.map(({ box, content }, index) => ({
        t: "add",
        parent: slideId,
        in: "blocks",
        id: ids[index] ?? "",
        node: { order: orders[index] ?? "", box: shifted(box, by), content },
      })),
    );
    if (refused.length > 0) return [];
    if (session.openSlide() === slideId) session.select(ids);
    return ids;
  });
}

type Where = "front" | "back" | "forward" | "backward";

function moved(ids: string[], chosen: Set<string>, where: Where) {
  const others = ids.filter((id) => !chosen.has(id));
  const own = ids.filter((id) => chosen.has(id));
  if (where === "front") return [...others, ...own];
  if (where === "back") return [...own, ...others];
  const towardsEnd = where === "forward" ? [...ids] : ids.toReversed();
  for (let index = towardsEnd.length - 2; index >= 0; index--) {
    const [id = "", next = ""] = towardsEnd.slice(index, index + 2);
    if (chosen.has(id) && !chosen.has(next)) towardsEnd.splice(index, 2, next, id);
  }
  return where === "forward" ? towardsEnd : towardsEnd.reverse();
}

/** Puts the selected blocks in front of or behind the others of their slide. */
export function reorder(session: Session, where: Where) {
  const slide = slideAt(session);
  if (!slide) return;
  const chosen = new Set(session.selection());
  const now = blockIds(slide);
  const wanted = moved(now, chosen, where);
  if (wanted.every((id, index) => id === now[index])) return;
  const sequence = wanted.map((id) => ({ id, order: slide.blocks[id]?.order ?? "" }));
  session.commit(
    [...arrange(sequence, chosen)].map(([id, value]) => ({ t: "set", id, path: "order", value })),
  );
}

/** A copy of each selected block, a little down and to the right, which becomes the selection. */
export function duplicate(session: Session) {
  const slideId = session.openSlide();
  if (slideId === null) return;
  place(
    session,
    slideId,
    selectedBlocks(session).map(([, { box, content }]) => ({ box, content })),
  );
}

/** Deletes the selected blocks. */
export function remove(session: Session) {
  const ids = selectedBlocks(session).map(([id]) => id);
  if (ids.length === 0) return;
  batch(() => {
    const refused = session.commit(ids.map((id) => ({ t: "del", id })));
    if (refused.length === 0) session.select([]);
  });
}
