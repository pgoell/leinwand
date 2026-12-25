import type { Deck } from "../deck/index.js";
import { blockIds, type Placed, slideIds, type TextContent } from "../session/content.ts";

const textOf = ({ paras }: TextContent) =>
  JSON.stringify(
    paras
      .map(({ runs, list }) => (list ? "- " : "") + runs.map(({ text }) => text).join(""))
      .join("\n"),
  );

function lineFor(id: string, { box, content, order, locked }: Placed) {
  const place = `at ${box.x},${box.y} size ${box.w}x${box.h}${box.rot ? ` turned ${box.rot}` : ""}`;
  const what = {
    text: () => `text ${(content as TextContent).size}px ${textOf(content as TextContent)}`,
    shape: () => `shape ${"shape" in content ? `${content.shape} ${content.fill}` : ""}`,
    image: () => `image ${"asset" in content ? content.asset : ""}`,
  }[content.type]();
  return `  ${id} [order ${order}] ${place}: ${what}${locked ? " (locked)" : ""}`;
}

/** A deck as text to take in at a glance: slides in order, the blocks of each from back to front. */
export function outline(deck: Deck) {
  const slides = slideIds(deck).flatMap((id) => {
    const slide = deck.slides[id];
    if (!slide) return [];
    const blocks = blockIds(slide).map((block) => lineFor(block, slide.blocks[block] as Placed));
    return [`slide ${id} [order ${slide.order}]`, ...blocks];
  });
  const { title, version, size } = deck;
  return [
    `deck ${JSON.stringify(title)}, id ${deck.id}, version ${version} (use it as base), slides are ${size.w}x${size.h}`,
    ...slides,
  ].join("\n");
}
