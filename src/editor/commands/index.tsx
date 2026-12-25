import { batch, onCleanup } from "solid-js";
import type { Box, Op } from "../../deck/index.js";
import { blockIds, type Session } from "../../session/index.ts";
import type { View } from "../canvas/index.tsx";
import { duplicate, remove, reorder, selectedBlocks } from "./blocks.ts";
import { installClipboard } from "./clipboard.ts";

export { duplicate, remove, reorder } from "./blocks.ts";
export { Toolbar } from "./toolbar.tsx";

const ARROWS: Record<string, [number, number] | undefined> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const FIELDS = "input, textarea, select, [contenteditable]:not([contenteditable=false])";

const isIn = (event: Event, selector: string) =>
  event.target instanceof Element && event.target.closest(selector) !== null;

/** A held arrow moves the blocks as a preview, and letting go makes it one step of undo. */
function createNudge(session: Session) {
  let start: [string, Box][] = [];
  let x = 0;
  let y = 0;
  const boxes = () =>
    start.map(([id, box]): [string, Box] => [id, { ...box, x: box.x + x, y: box.y + y }]);

  function by(dx: number, dy: number) {
    if (start.length === 0) start = selectedBlocks(session).map(([id, { box }]) => [id, box]);
    if (start.length === 0) return;
    x += dx;
    y += dy;
    session.setPreview(Object.fromEntries(boxes()));
  }

  function finish() {
    if (start.length === 0) return;
    const ops = boxes().map(([id, value]): Op => ({ t: "set", id, path: "box", value }));
    start = [];
    x = 0;
    y = 0;
    batch(() => {
      session.commit(ops);
      session.setPreview(null);
    });
  }

  return { by, finish, isOn: () => start.length > 0 };
}

type Action = (event: KeyboardEvent) => void;

const withMod = (session: Session): Record<string, Action | undefined> => ({
  z: ({ shiftKey }) => (shiftKey ? session.redo() : session.undo()),
  y: () => session.redo(),
  a: () => {
    const slide = session.deck().slides[session.openSlide() ?? ""];
    if (slide) session.select(blockIds(slide));
  },
  d: () => duplicate(session),
  "]": ({ shiftKey }) => reorder(session, shiftKey ? "front" : "forward"),
  "}": () => reorder(session, "front"),
  "[": ({ shiftKey }) => reorder(session, shiftKey ? "back" : "backward"),
  "{": () => reorder(session, "back"),
});

const alone = (session: Session): Record<string, Action | undefined> => ({
  Delete: () => remove(session),
  Backspace: () => remove(session),
  Escape: ({ repeat }) => {
    if (repeat) return;
    if (session.selection().length > 0) session.select([]);
    else session.open(null);
  },
});

/** Opens the one selected text. A key that types something is left to land in it. */
function openText(session: Session, event: KeyboardEvent) {
  const [only, ...more] = selectedBlocks(session);
  if (!only || more.length > 0 || only[1].content.type !== "text") return;
  if (event.key === "Enter") {
    event.preventDefault();
    session.edit(only[0], "all");
  } else if (event.key.length === 1 || event.key === "Dead") {
    session.edit(only[0], "end");
  }
}

/** The keys that work while no text is being typed in, and copy, cut and paste. */
export function installCommands(session: Session, _view: View) {
  const isMac = /Mac|iP/.test(navigator.platform);
  const nudge = createNudge(session);
  const chords = withMod(session);
  const keys = alone(session);
  const isTyping = (event: Event) => session.editing() !== null || isIn(event, FIELDS);

  function actionFor(event: KeyboardEvent): Action | undefined {
    if (isMac ? event.metaKey : event.ctrlKey) return chords[event.key.toLowerCase()];
    if (event.altKey || event.ctrlKey || event.metaKey) return undefined;
    const [dx, dy] = ARROWS[event.key] ?? [];
    if (dx === undefined || dy === undefined) return keys[event.key];
    return ({ shiftKey }) => nudge.by(dx * (shiftKey ? 10 : 1), dy * (shiftKey ? 10 : 1));
  }

  function press(event: KeyboardEvent) {
    const isPressingButton = isIn(event, "button") && ["Enter", " "].includes(event.key);
    if (isPressingButton || event.altKey || event.ctrlKey || event.metaKey) return;
    openText(session, event);
  }

  function down(event: KeyboardEvent) {
    if (!ARROWS[event.key]) nudge.finish();
    if (event.defaultPrevented || isTyping(event)) return;
    const isDragging = !nudge.isOn() && Object.keys(session.preview).length > 0;
    if (isDragging) return;
    const action = actionFor(event);
    if (!action) return press(event);
    event.preventDefault();
    action(event);
  }

  function up(event: KeyboardEvent) {
    if (ARROWS[event.key]) nudge.finish();
  }

  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", nudge.finish);
  window.addEventListener("pointerdown", nudge.finish, { capture: true });
  onCleanup(() => {
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", nudge.finish);
    window.removeEventListener("pointerdown", nudge.finish, { capture: true });
  });
  installClipboard(session, isTyping);
}
