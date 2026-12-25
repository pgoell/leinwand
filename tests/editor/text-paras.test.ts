import { expect, test } from "vitest";
import { placeAt, positionOf, toDoc, toParas } from "../../src/editor/text/document.ts";
import { hasMark, isBlank, setMark, splice } from "../../src/editor/text/paras.ts";
import type { Para } from "../../src/session/index.ts";

const p = (text: string, list?: Para["list"]): Para => ({
  runs: text === "" ? [] : [{ text }],
  ...(list && { list }),
});

const MIXED: Para[] = [
  p("Tide table"),
  { runs: [{ text: "High at " }, { text: "six", bold: true }, { text: ", low", italic: true }] },
  p("one", "bullet"),
  p("", "bullet"),
  p("first", "number"),
  p(""),
  { runs: [{ text: "a\nb\n", bold: true, italic: true }], list: "number" },
  p(""),
];

test("a text survives the way into ProseMirror and back", () => {
  expect(toParas(toDoc(MIXED))).toEqual(MIXED);
  expect(toParas(toDoc([]))).toEqual([p("")]);
});

test("neighbours with the same list are one list", () => {
  const names = toDoc(MIXED).children.map(({ type, childCount }) => `${type.name} ${childCount}`);
  expect(names).toEqual([
    "paragraph 1",
    "paragraph 3",
    "bullet 2",
    "number 1",
    "paragraph 0",
    "number 1",
    "paragraph 0",
  ]);
});

test("runs with the same marks become one, and empty ones go", () => {
  const split: Para[] = [
    { runs: [{ text: "ka" }, { text: "" }, { text: "yak" }, { text: "s", bold: true }] },
  ];
  expect(toParas(toDoc(split))).toEqual([{ runs: [{ text: "kayak" }, { text: "s", bold: true }] }]);
});

test("every place has a position and gets it back", () => {
  const doc = toDoc(MIXED);
  for (const [index, para] of MIXED.entries()) {
    const length = para.runs.reduce((sum, run) => sum + run.text.length, 0);
    for (let offset = 0; offset <= length; offset++) {
      expect(placeAt(doc, positionOf(doc, { index, offset }))).toEqual({ index, offset });
    }
  }
});

test("marks go on and off, and join the runs", () => {
  const some: Para[] = [{ runs: [{ text: "a" }, { text: "b", bold: true }] }, p("")];
  expect(hasMark(some, "bold")).toBe(false);
  const all = setMark(some, "bold", true);
  expect(all).toEqual([{ runs: [{ text: "ab", bold: true }] }, p("")]);
  expect(hasMark(all, "bold")).toBe(true);
  expect(setMark(all, "bold", false)).toEqual([p("ab"), p("")]);
  expect(setMark(some, "number", true).map(({ list }) => list)).toEqual(["number", "number"]);
  expect(setMark([p("a", "bullet")], "bullet", false)).toEqual([p("a")]);
});

test("characters go in with the kind of the paragraph they land in", () => {
  const at = { index: 0, offset: 2 };
  expect(splice([p("ab", "bullet")], at, at, [p("c")])).toEqual({
    paras: [p("abc", "bullet")],
    end: { index: 0, offset: 3 },
  });
});

test("two empty paragraphs are a press of Enter", () => {
  const at = { index: 0, offset: 1 };
  expect(splice([p("ab", "number")], at, at, [p(""), p("")])).toEqual({
    paras: [p("a", "number"), p("b", "number")],
    end: { index: 1, offset: 0 },
  });
});

test("nothing in place of a stretch over paragraphs joins its ends", () => {
  const from = { index: 0, offset: 1 };
  const to = { index: 2, offset: 1 };
  expect(splice([p("ab"), p("x"), p("cd", "bullet")], from, to, [])).toEqual({
    paras: [p("ad")],
    end: { index: 0, offset: 1 },
  });
});

test("a list pasted into an empty paragraph stays a list", () => {
  const at = { index: 0, offset: 0 };
  const list = [p("a", "bullet"), p("b", "bullet")];
  expect(splice([p("")], at, at, list).paras).toEqual(list);
  expect(splice([p("")], at, at, list).end).toEqual({ index: 1, offset: 1 });
});

test("a text without characters is blank, however many paragraphs it has", () => {
  expect(isBlank([p(""), p("", "bullet")])).toBe(true);
  expect(isBlank([p(""), p(" ")])).toBe(false);
});
