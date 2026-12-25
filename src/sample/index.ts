import type { Block, Box, Deck, Slide } from "../deck/index.js";
import type { Content, Para } from "../session/index.ts";

const order = (index: number) => `a${String(index).padStart(4, "0")}`;

const INK = "#1d2733";
const MUTED = "#5b6b7b";
const SEA = "#1f5673";
const CORAL = "#e4572e";
const SAND = "#fbf3e4";

const plain = (...lines: string[]): Para[] => lines.map((text) => ({ runs: [{ text }] }));
const bullets = (...lines: string[]): Para[] =>
  lines.map((text) => ({ list: "bullet", runs: [{ text }] }));

const text = (
  paras: Para[],
  size: number,
  more: { color?: string; fill?: string } = {},
): Content => ({
  type: "text",
  paras,
  size,
  color: INK,
  align: "left",
  ...more,
});

const rect = (fill: string): Content => ({ type: "shape", shape: "rect", fill });

const blocks = (prefix: string, parts: [Box, Content][]): Record<string, Block> =>
  Object.fromEntries(
    parts.map(([box, content], index) => [
      `${prefix}b${index + 1}`,
      { order: order(index), box, content },
    ]),
  );

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });

const title = (prefix: string): Record<string, Block> =>
  blocks(prefix, [
    [box(0, 0, 640, 1080), rect(SEA)],
    [box(120, 120, 80, 80), { type: "shape", shape: "ellipse", fill: CORAL }],
    [box(760, 330, 1040, 220), text(plain("Tidewater Kayak Club"), 96)],
    [
      box(760, 560, 1040, 90),
      text(plain("Season plan, made up for this demo"), 40, { color: MUTED }),
    ],
    [
      box(760, 880, 600, 60),
      text(plain("Harbour hall, first Thursday of May"), 28, { color: MUTED }),
    ],
  ]);

const cards = (prefix: string): Record<string, Block> =>
  blocks(prefix, [
    [box(120, 90, 1400, 120), text(plain("Three things this season"), 64)],
    [box(120, 300, 520, 560), rect(SAND)],
    [box(700, 300, 520, 560), rect(SAND)],
    [box(1280, 300, 520, 560), rect(SAND)],
    [box(160, 340, 440, 80), text(plain("New boats"), 44, { color: SEA })],
    [box(160, 440, 440, 380), text(plain("Six sea kayaks replace the oldest of the fleet."), 32)],
    [box(740, 340, 440, 80), text(plain("Evening tours"), 44, { color: SEA })],
    [
      box(740, 440, 440, 380),
      text(plain("Every Wednesday at six, out to the seal bank and back."), 32),
    ],
    [box(1320, 340, 440, 80), text(plain("Beginners"), 44, { color: SEA })],
    [
      box(1320, 440, 440, 380),
      text(plain("A course of four Saturdays, with a boat for everyone."), 32),
    ],
  ]);

const picture = (prefix: string): Record<string, Block> =>
  blocks(prefix, [
    [box(120, 90, 1000, 120), text(plain("What a tour needs"), 64)],
    [
      box(120, 280, 820, 520),
      text(
        bullets(
          "A boat and a paddle",
          "A vest that fits",
          "Water, and something sweet",
          "Someone who knows the tide",
        ),
        40,
      ),
    ],
    [box(1040, 240, 760, 570), { type: "image", asset: "kayak.svg" }],
    [box(1040, 840, 760, 60), text(plain("Drawn for this demo"), 24, { color: MUTED })],
  ]);

const KINDS = [title, cards, picture];

/** Small labels and dots in rows along the bottom, until the slide has `perSlide` blocks. */
function padded(prefix: string, own: Record<string, Block>, perSlide: number) {
  const extra: [Box, Content][] = [];
  for (let index = Object.keys(own).length; index < perSlide; index++) {
    const place = box(120 + (index % 12) * 140, 920 + Math.floor(index / 12) * 50, 120, 36);
    extra.push([
      place,
      index % 2 ? text(plain(`Note ${index}`), 20, { color: MUTED }) : rect(SAND),
    ]);
  }
  const more = Object.entries(blocks(`${prefix}x`, extra)).map(
    ([id, block], index): [string, Block] => [id, { ...block, order: order(100 + index) }],
  );
  return { ...own, ...Object.fromEntries(more) };
}

/**
 * A made-up deck. More than three slides repeat the first three, and
 * `perSlide` fills every slide up to that many blocks, for tests of speed.
 */
export function sampleDeck(count = 3, perSlide = 0): Deck {
  const slides: Record<string, Slide> = {};
  for (let index = 0; index < count; index++) {
    const id = `s${index + 1}`;
    const kind = KINDS[index % KINDS.length] ?? title;
    slides[id] = {
      order: order(index),
      layout: "blank",
      blocks: padded(id, kind(id), perSlide),
      builds: {},
    };
  }
  return {
    schema: 1,
    id: "sample",
    version: 0,
    title: "Tidewater Kayak Club",
    size: { w: 1920, h: 1080 },
    theme: {},
    masters: {},
    layouts: { blank: { name: "Blank" } },
    slides,
  };
}
