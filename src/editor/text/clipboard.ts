import type { Para, Run } from "../../session/index.ts";
import { joinRuns } from "./paras.ts";

type Style = { bold: boolean; italic: boolean; pre: boolean; list?: Para["list"] };

const SKIPPED = "script, style, title, template, noscript";
const BLOCKS =
  "p, li, ul, ol, div, h1, h2, h3, h4, h5, h6, table, tr, td, th, blockquote, pre, section, article, header, footer, main, dl, dt, dd, figure, hr";

function styleOf(element: HTMLElement, outer: Style): Style {
  const { fontWeight, fontStyle, whiteSpace } = element.style;
  const style = { ...outer };
  if (element.matches("b, strong")) style.bold = true;
  if (element.matches("i, em")) style.italic = true;
  if (fontWeight) style.bold = fontWeight.startsWith("bold") || Number(fontWeight) >= 600;
  if (fontStyle) style.italic = fontStyle !== "normal";
  if (whiteSpace || element.matches("pre"))
    style.pre = (whiteSpace || "pre").startsWith("pre") || whiteSpace === "break-spaces";
  if (element.matches("li"))
    style.list = element.parentElement?.matches("ol") ? "number" : "bullet";
  return style;
}

/** What another program, or this one, has put on the clipboard as HTML. */
export function parasFromHtml(html: string): Para[] {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const paras: Para[] = [];
  let runs: Run[] | null = null;
  let isPre = false;

  function close() {
    const last = runs?.at(-1);
    if (last) last.text = isPre ? last.text.replace(/\n$/, "") : last.text.trimEnd();
    if (runs) runs.splice(0, runs.length, ...joinRuns(runs));
    runs = null;
  }

  function open(list: Para["list"]) {
    runs = [];
    paras.push(list ? { runs, list } : { runs });
    return runs;
  }

  function write(text: string, style: Style) {
    const sofar = runs?.at(-1)?.text ?? "";
    const own = style.pre ? text.replace(/\r\n?/g, "\n") : text.replace(/[ \t\r\n]+/g, " ");
    const kept = !style.pre && (sofar === "" || /\s$/.test(sofar)) ? own.trimStart() : own;
    if (kept === "") return;
    isPre = style.pre;
    (runs ?? open(style.list)).push({
      text: kept,
      ...(style.bold && { bold: true }),
      ...(style.italic && { italic: true }),
    });
  }

  function walkBlock(element: HTMLElement, style: Style) {
    close();
    const count = paras.length;
    for (const child of element.childNodes) walk(child, style);
    if (paras.length === count && element.matches("p, li")) open(style.list);
    close();
  }

  function walk(node: Node, outer: Style) {
    if (node instanceof Text) write(node.data, outer);
    if (!(node instanceof HTMLElement) || node.matches(SKIPPED)) return;
    const style = styleOf(node, outer);
    if (node.matches("br")) {
      if (runs) write("\n", { ...style, pre: true });
      else {
        open(style.list);
        close();
      }
    } else if (node.matches(BLOCKS)) walkBlock(node, style);
    else for (const child of node.childNodes) walk(child, style);
  }

  for (const child of body.childNodes) walk(child, { bold: false, italic: false, pre: false });
  close();
  return paras;
}

/** Plain text, one paragraph a line, with the marks of the place where it goes. */
export const parasFromText = (text: string, marks: Omit<Run, "text">): Para[] =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/\n$/, "")
    .split("\n")
    .map((line) => ({ runs: line === "" ? [] : [{ text: line, ...marks }] }));
