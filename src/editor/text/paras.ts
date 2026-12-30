import type { Para, Run } from "../../session/index.ts";

export type Mark = "bold" | "italic" | "bullet" | "number";
/** A caret in a text: which paragraph, and how many characters into it. */
export type Place = { index: number; offset: number };

const isList = (mark: Mark) => mark === "bullet" || mark === "number";
const sameMarks = (a: Run, b: Run) => a.bold === b.bold && a.italic === b.italic;
const withRuns = (para: Para, runs: Run[]): Para => ({ ...para, runs });

const withList = ({ runs }: Para, list: Para["list"]): Para => (list ? { runs, list } : { runs });

/** Runs without empty ones, and with neighbours of the same marks made one. */
export function joinRuns(runs: Run[]): Run[] {
  const joined: Run[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (last && sameMarks(last, run))
      joined[joined.length - 1] = { ...last, text: last.text + run.text };
    else if (run.text !== "") joined.push(run);
  }
  return joined;
}

export const lengthOf = (para: Para) => para.runs.reduce((sum, run) => sum + run.text.length, 0);

export const isBlank = (paras: Para[]) => paras.every((para) => lengthOf(para) === 0);

function cut(runs: Run[], from: number, to: number): Run[] {
  let start = 0;
  return runs.flatMap((run) => {
    const text = run.text.slice(Math.max(from - start, 0), Math.max(to - start, 0));
    start += run.text.length;
    return text === "" ? [] : [{ ...run, text }];
  });
}

/** Whether all of the paragraphs have a mark. Bold and italic look only at what has characters. */
export function hasMark(paras: Para[], mark: Mark): boolean {
  if (isList(mark)) return paras.length > 0 && paras.every((para) => para.list === mark);
  const runs = paras.flatMap((para) => para.runs).filter((run) => run.text !== "");
  return runs.length > 0 && runs.every((run) => run[mark as "bold" | "italic"]);
}

export function setMark(paras: Para[], mark: Mark, on: boolean): Para[] {
  if (isList(mark))
    return paras.map((para) => withList(para, on ? (mark as Para["list"]) : undefined));
  return paras.map((para) => {
    const runs = para.runs.map((run) => {
      const { [mark as "bold" | "italic"]: _, ...rest } = run;
      return on ? { ...rest, [mark]: true } : rest;
    });
    return withRuns(para, joinRuns(runs));
  });
}

/** The same with paragraphs `first` to `last` marked, both included. */
export const setMarkAt = (
  paras: Para[],
  { first, last }: { first: number; last: number },
  mark: Mark,
  on: boolean,
) => [
  ...paras.slice(0, first),
  ...setMark(paras.slice(first, last + 1), mark, on),
  ...paras.slice(last + 1),
];

/**
 * Puts paragraphs in place of a stretch of text. The first joins the paragraph
 * at `from` and the last takes the rest of the one at `to`, so that one
 * paragraph goes in as mere characters, and two empty ones are a press of Enter.
 *
 * @returns the new text, and the caret after what was put in
 */
export function splice(
  paras: Para[],
  from: Place,
  to: Place,
  inserted: Para[],
): { paras: Para[]; end: Place } {
  const target = paras[from.index] ?? { runs: [] };
  const tail = paras[to.index] ?? { runs: [] };
  const isSingle = inserted.length <= 1;
  const bringsLists = inserted.some((para) => para.list);
  const before = cut(target.runs, 0, from.offset);
  const after = cut(tail.runs, to.offset, Number.POSITIVE_INFINITY);
  const keepsTarget = isSingle || !bringsLists || before.length > 0;

  const middle = (isSingle ? [inserted[0] ?? { runs: [] }] : inserted).map((para, index, all) => {
    const list = index === 0 && keepsTarget ? target.list : bringsLists ? para.list : target.list;
    const runs = [
      ...(index === 0 ? before : []),
      ...para.runs,
      ...(index === all.length - 1 ? after : []),
    ];
    return withList(withRuns(para, joinRuns(runs)), list);
  });
  const last = middle.length - 1;
  const rest = after.reduce((sum, run) => sum + run.text.length, 0);
  return {
    paras: [...paras.slice(0, from.index), ...middle, ...paras.slice(to.index + 1)],
    end: { index: from.index + last, offset: lengthOf(middle[last] as Para) - rest },
  };
}
