import type { Block, Box, Deck, Slide } from "../deck/index.js";

/** One stretch of text with the same marks. */
export type Run = { text: string; bold?: true; italic?: true };
export type Para = { runs: Run[]; list?: "bullet" | "number" };

/** `size` is the font size in slide pixels. `fill` is the background of the box. */
export type TextContent = {
  type: "text";
  paras: Para[];
  size: number;
  color: string;
  align: "left" | "center" | "right";
  fill?: string;
};
export type ShapeContent = { type: "shape"; shape: "rect" | "ellipse"; fill: string };
/** `asset` is a file name that the server has under `/assets/`. */
export type ImageContent = { type: "image"; asset: string };
export type Content = TextContent | ShapeContent | ImageContent;

/** A block that the editor can draw: it has a place of its own and a content it knows. */
export type Placed = Block & { box: Box; content: Content };

const KNOWN = ["text", "shape", "image"];

export const isPlaced = (block: Block | undefined): block is Placed =>
  block?.box !== undefined && KNOWN.includes(block.content.type);

const byOrder = (a: [string, { order: string }], b: [string, { order: string }]) =>
  a[1].order < b[1].order ? -1 : a[1].order > b[1].order ? 1 : a[0] < b[0] ? -1 : 1;

/** The ids of a deck's slides, first slide first. */
export const slideIds = (deck: Deck) =>
  Object.entries(deck.slides)
    .sort(byOrder)
    .map(([id]) => id);

/** The ids of a slide's blocks that the editor can draw, from the back to the front. */
export const blockIds = (slide: Slide) =>
  Object.entries(slide.blocks)
    .filter(([, block]) => isPlaced(block))
    .sort(byOrder)
    .map(([id]) => id);

/** The slide that holds a block. */
export const slideOf = (deck: Deck, blockId: string) =>
  Object.keys(deck.slides).find((id) => Object.hasOwn(deck.slides[id]?.blocks ?? {}, blockId));

export const freshId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 12);
