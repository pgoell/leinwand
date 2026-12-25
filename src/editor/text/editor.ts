import { keydownHandler } from "prosemirror-keymap";
import { type Command, EditorState, TextSelection, type Transaction } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { type Accessor, createSignal } from "solid-js";
import type { Caret, Para, Run } from "../../session/index.ts";
import { parasFromHtml, parasFromText } from "./clipboard.ts";
import { clipboardSerializer, placeAt, positionOf, schema, toDoc, toParas } from "./document.ts";
import { hasMark, isBlank, lengthOf, type Mark, setMarkAt, splice } from "./paras.ts";

/** The one text that is being typed in. */
export type Editor = {
  paras: Accessor<Para[]>;
  /** Shows a text that came from elsewhere. The caret stays with the characters around it. */
  show(paras: Para[]): void;
  /** Takes the focus, at once, and puts the caret there. */
  focus(caret?: Caret): void;
  isOn(mark: Mark): boolean;
  toggle(mark: Mark): void;
  destroy(): void;
};

type Events = {
  /** The person has changed the text. */
  onChange(): void;
  /** Before and after a change that is a step of undo by itself, such as a paste. */
  onStep(): void;
  onUndo(): void;
  onRedo(): void;
  onEscape(): void;
};

const KEPT_INSIDE = [
  "keydown",
  "keypress",
  "keyup",
  "copy",
  "cut",
  "paste",
  "pointerdown",
  "dblclick",
];

function ends({ doc, selection }: EditorState) {
  return { from: placeAt(doc, selection.from), to: placeAt(doc, selection.to) };
}

function rewrite(state: EditorState, paras: Para[]): Transaction {
  return state.tr.replaceWith(0, state.doc.content.size, toDoc(paras).content);
}

const select = (tr: Transaction, from: number, to = from) =>
  tr.setSelection(TextSelection.create(tr.doc, from, to));

/** Puts paragraphs in place of what is selected. */
function put(state: EditorState, inserted: Para[]): Transaction {
  const { from, to } = ends(state);
  const next = splice(toParas(state.doc), from, to, inserted);
  const tr = rewrite(state, next.paras);
  return select(tr, positionOf(tr.doc, next.end));
}

const marksHere = ({ storedMarks, selection: { $from, $to } }: EditorState) =>
  storedMarks ?? ($from.pos === $to.pos ? $from.marks() : ($from.marksAcross($to) ?? []));

function runHere(state: EditorState): Omit<Run, "text"> {
  const names = marksHere(state).map(({ type }) => type.name);
  return {
    ...(names.includes("bold") && { bold: true }),
    ...(names.includes("italic") && { italic: true }),
  };
}

const enter: Command = (state, dispatch) => {
  const paras = toParas(state.doc);
  const { from } = ends(state);
  const here = paras[from.index] as Para;
  if (state.selection.empty && here.list && lengthOf(here) === 0) return leaveList(state, dispatch);
  dispatch?.(put(state, [{ runs: [] }, { runs: [] }]).ensureMarks(marksHere(state)));
  return true;
};

const lineBreak: Command = (state, dispatch) => {
  dispatch?.(
    put(state, [{ runs: [{ text: "\n", ...runHere(state) }] }]).ensureMarks(marksHere(state)),
  );
  return true;
};

const leaveList: Command = (state, dispatch) => {
  const { from } = ends(state);
  const list = toParas(state.doc)[from.index]?.list;
  if (!list) return false;
  dispatch?.(listed(state, list, false).ensureMarks(marksHere(state)));
  return true;
};

function listed(state: EditorState, mark: Mark, on: boolean): Transaction {
  const { from, to } = ends(state);
  const range = { first: from.index, last: to.index };
  const tr = rewrite(state, setMarkAt(toParas(state.doc), range, mark, on));
  return select(tr, positionOf(tr.doc, from), positionOf(tr.doc, to));
}

/** Deletes what is selected, or joins two paragraphs. Within one, the browser deletes. */
const erase =
  (direction: -1 | 1): Command =>
  (state, dispatch) => {
    if (!state.selection.empty) {
      dispatch?.(put(state, []).ensureMarks(marksHere(state)));
      return true;
    }
    const paras = toParas(state.doc);
    const { from } = ends(state);
    const isAtEdge = from.offset === (direction < 0 ? 0 : lengthOf(paras[from.index] as Para));
    if (!isAtEdge) return false;
    if (direction < 0 && leaveList(state, dispatch)) return true;
    const first = direction < 0 ? from.index - 1 : from.index;
    const before = paras[first];
    if (!before || first + 1 >= paras.length) return true;
    const seam = { index: first, offset: lengthOf(before) };
    const next = splice(paras, seam, { index: first + 1, offset: 0 }, []);
    const tr = rewrite(state, next.paras);
    dispatch?.(select(tr, positionOf(tr.doc, seam)));
    return true;
  };

const selectAll: Command = (state, dispatch) => {
  const last = toParas(state.doc).length - 1;
  dispatch?.(
    select(
      state.tr,
      positionOf(state.doc, { index: 0, offset: 0 }),
      positionOf(state.doc, { index: last, offset: Number.POSITIVE_INFINITY }),
    ),
  );
  return true;
};

function isOn(state: EditorState, mark: Mark): boolean {
  const { from, to } = ends(state);
  const paras = toParas(state.doc);
  if (mark === "bullet" || mark === "number")
    return hasMark(paras.slice(from.index, to.index + 1), mark);
  if (state.selection.empty) return marksHere(state).some(({ type }) => type.name === mark);
  const picked = state.doc.cut(state.selection.from, state.selection.to);
  return hasMark(toParas(picked), mark);
}

function toggled(state: EditorState, mark: Mark): Transaction {
  const on = !isOn(state, mark);
  if (mark === "bullet" || mark === "number") return listed(state, mark, on);
  const { from, to, empty } = state.selection;
  const type = schema.marks[mark];
  if (empty) return on ? state.tr.addStoredMark(type.create()) : state.tr.removeStoredMark(type);
  return on ? state.tr.addMark(from, to, type.create()) : state.tr.removeMark(from, to, type);
}

/** Where the text differs, in both versions, or null if it does not. */
function difference(old: EditorState["doc"], next: EditorState["doc"]) {
  const start = old.content.findDiffStart(next.content);
  const end = old.content.findDiffEnd(next.content);
  if (start === null || !end) return null;
  const overlap = Math.max(start - Math.min(end.a, end.b), 0);
  return { start, oldEnd: end.a + overlap, nextEnd: end.b + overlap };
}

/**
 * Takes the focus. For 200 ms after that ProseMirror undoes a move of the caret
 * to the start of the text, as a guard against browsers that lose the caret on
 * focus. Here the caret is set in the same moment, so such a move is the person's.
 */
function focusNow(view: EditorView) {
  view.focus();
  (view as unknown as { input: { lastFocus: number } }).input.lastFocus = 0;
}

/**
 * Opens a text for typing.
 *
 * @param mount becomes the editable element itself, and must be empty
 */
export function createEditor(mount: HTMLElement, start: Para[], events: Events): Editor {
  const [state, setState] = createSignal(EditorState.create({ doc: toDoc(start) }));
  let isOutside = false;

  function dispatch(tr: Transaction) {
    const isStep = tr.docChanged && tr.getMeta("uiEvent") !== undefined;
    if (isStep) events.onStep();
    const next = state().apply(tr);
    view.updateState(next);
    setState(next);
    if (tr.docChanged && !isOutside) events.onChange();
    if (isStep) events.onStep();
  }

  function toggle(mark: Mark) {
    dispatch(toggled(state(), mark).setMeta("uiEvent", "format"));
    focusNow(view);
  }

  const command = (run: () => void) => () => {
    run();
    return true;
  };
  const keys = keydownHandler({
    Enter: enter,
    "Shift-Enter": lineBreak,
    "Mod-Enter": enter,
    Backspace: erase(-1),
    "Shift-Backspace": erase(-1),
    "Mod-Backspace": erase(-1),
    "Alt-Backspace": erase(-1),
    Delete: erase(1),
    "Mod-Delete": erase(1),
    "Alt-Delete": erase(1),
    Tab: () => true,
    "Shift-Tab": () => true,
    "Mod-a": selectAll,
    "Mod-b": command(() => toggle("bold")),
    "Mod-i": command(() => toggle("italic")),
    "Mod-u": () => true,
    "Mod-z": command(events.onUndo),
    "Mod-Shift-z": command(events.onRedo),
    "Mod-y": command(events.onRedo),
    Escape: command(events.onEscape),
  });

  const view = new EditorView(
    { mount },
    {
      state: state(),
      dispatchTransaction: dispatch,
      attributes: { spellcheck: "false", autocorrect: "off", autocapitalize: "off" },
      handleKeyDown: keys,
      handleScrollToSelection: () => true,
      handleTextInput(_, __, ___, text) {
        const { from, to } = ends(state());
        if (from.index === to.index) return false;
        dispatch(put(state(), [{ runs: [{ text, ...runHere(state()) }] }]));
        return true;
      },
      clipboardSerializer,
      clipboardTextSerializer: ({ content }) => content.textBetween(0, content.size, "\n"),
      handleDOMEvents: {
        paste(_, event) {
          event.preventDefault();
          const html = event.clipboardData?.getData("text/html");
          const text = event.clipboardData?.getData("text/plain");
          const fromHtml = html ? parasFromHtml(html) : [];
          const paras =
            isBlank(fromHtml) && text ? parasFromText(text, runHere(state())) : fromHtml;
          if (!isBlank(paras)) dispatch(put(state(), paras).setMeta("uiEvent", "paste"));
          return true;
        },
      },
    },
  );
  for (const name of KEPT_INSIDE) mount.addEventListener(name, (event) => event.stopPropagation());

  function place(caret: Caret) {
    if (caret === "all") {
      selectAll(state(), dispatch);
      return;
    }
    const point = caret === "end" ? null : view.posAtCoords({ left: caret.x, top: caret.y });
    const last = { index: toParas(state().doc).length - 1, offset: Number.POSITIVE_INFINITY };
    const position = point ? positionOf(state().doc, placeAt(state().doc, point.pos)) : undefined;
    dispatch(select(state().tr, position ?? positionOf(state().doc, last)));
  }

  return {
    paras: () => toParas(state().doc),
    show(paras) {
      const changed = difference(state().doc, toDoc(paras));
      if (!changed) return;
      const { start: first, oldEnd, nextEnd } = changed;
      const moved = (position: number) => {
        if (position < first) return position;
        return position > oldEnd ? position + nextEnd - oldEnd : nextEnd;
      };
      const { anchor, head } = state().selection;
      const tr = rewrite(state(), paras);
      const at = (position: number) => positionOf(tr.doc, placeAt(tr.doc, moved(position)));
      isOutside = true;
      dispatch(select(tr, at(anchor), at(head)));
      isOutside = false;
    },
    focus(caret) {
      if (caret) place(caret);
      focusNow(view);
    },
    isOn: (mark) => isOn(state(), mark),
    toggle,
    destroy: () => view.destroy(),
  };
}
