import { DOMSerializer, type Node, Schema } from "prosemirror-model";
import type { Para, Run } from "../../session/index.ts";
import { joinRuns, type Place } from "./paras.ts";

/**
 * What a text can hold. A line break inside a paragraph is a "\n" in the text,
 * and `whitespace: "pre"` keeps ProseMirror from reading it back as a space.
 */
export const schema = new Schema({
  nodes: {
    doc: { content: "(paragraph | bullet | number)+" },
    paragraph: {
      content: "text*",
      whitespace: "pre",
      selectable: false,
      parseDOM: [{ tag: "p" }],
      toDOM: () => ["p", 0],
    },
    bullet: {
      content: "item+",
      selectable: false,
      parseDOM: [{ tag: "ul" }],
      toDOM: () => ["ul", 0],
    },
    number: {
      content: "item+",
      selectable: false,
      parseDOM: [{ tag: "ol" }],
      toDOM: () => ["ol", 0],
    },
    item: {
      content: "text*",
      whitespace: "pre",
      selectable: false,
      parseDOM: [{ tag: "li" }],
      toDOM: () => ["li", 0],
    },
    text: {},
  },
  marks: {
    bold: { parseDOM: [{ tag: "strong" }, { tag: "b" }], toDOM: () => ["strong", 0] },
    italic: { parseDOM: [{ tag: "em" }, { tag: "i" }], toDOM: () => ["em", 0] },
  },
});

const { paragraph, bullet, number, item } = schema.nodes;

export const marksOf = ({ bold, italic }: Omit<Run, "text">) => [
  ...(bold ? [schema.mark("bold")] : []),
  ...(italic ? [schema.mark("italic")] : []),
];

const inline = (para: Para) =>
  joinRuns(para.runs).map((run) => schema.text(run.text, marksOf(run)));

export function toDoc(paras: Para[]): Node {
  const blocks: Node[] = [];
  let index = 0;
  while (index < paras.length) {
    const { list } = paras[index] as Para;
    if (!list) {
      blocks.push(paragraph.create(null, inline(paras[index++] as Para)));
      continue;
    }
    const items: Node[] = [];
    while (paras[index]?.list === list)
      items.push(item.create(null, inline(paras[index++] as Para)));
    blocks.push((list === "bullet" ? bullet : number).create(null, items));
  }
  return schema.topNodeType.create(null, blocks.length > 0 ? blocks : [paragraph.create()]);
}

/** The paragraphs of a document, each with the position where its characters start. */
function* textblocks(doc: Node): Generator<{ node: Node; start: number; list?: Para["list"] }> {
  let position = 0;
  for (const block of doc.children) {
    if (block.isTextblock) yield { node: block, start: position + 1 };
    else {
      let inside = position + 1;
      for (const node of block.children) {
        yield { node, start: inside + 1, list: block.type === bullet ? "bullet" : "number" };
        inside += node.nodeSize;
      }
    }
    position += block.nodeSize;
  }
}

const toRun = (text: Node): Run => ({
  text: text.text ?? "",
  ...(text.marks.some(({ type }) => type.name === "bold") && { bold: true }),
  ...(text.marks.some(({ type }) => type.name === "italic") && { italic: true }),
});

export const toParas = (doc: Node): Para[] =>
  [...textblocks(doc)].map(({ node, list }) => ({
    runs: joinRuns(node.children.map(toRun)),
    ...(list && { list }),
  }));

export function placeAt(doc: Node, position: number): Place {
  const blocks = [...textblocks(doc)];
  const index = Math.max(
    blocks.findLastIndex(({ start }) => start <= position),
    0,
  );
  const { start, node } = blocks[index] as { start: number; node: Node };
  return { index, offset: Math.min(Math.max(position - start, 0), node.content.size) };
}

export function positionOf(doc: Node, { index, offset }: Place): number {
  const block = [...textblocks(doc)][index];
  return block ? block.start + Math.min(offset, block.node.content.size) : doc.content.size;
}

const serializer = DOMSerializer.fromSchema(schema);

/**
 * A text as plain elements, the same ones that ProseMirror makes while it is
 * typed in, with its `<br>` that keeps an empty last line open.
 */
export function toElements(paras: Para[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  serializer.serializeFragment(toDoc(paras).content, { document }, fragment);
  for (const line of fragment.querySelectorAll("p, li")) {
    if (line.textContent === "" || line.textContent?.endsWith("\n"))
      line.append(document.createElement("br"));
  }
  return fragment;
}

/** For the clipboard: other programs keep the line breaks and the spaces only if told so. */
export const clipboardSerializer = new DOMSerializer(
  {
    ...serializer.nodes,
    paragraph: () => ["p", { style: "white-space: pre-wrap" }, 0],
    item: () => ["li", { style: "white-space: pre-wrap" }, 0],
  },
  serializer.marks,
);
