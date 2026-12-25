import {
  type Accessor,
  batch,
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  on,
  onCleanup,
  onMount,
  type Setter,
  untrack,
} from "solid-js";
import { type Op, same } from "../../deck/index.js";
import { isPlaced, type Session, slideOf, type TextContent } from "../../session/index.ts";
import { createEditor, type Editor } from "./editor.ts";
import { isBlank } from "./paras.ts";

const PAUSE_MS = 800;

const open = new WeakMap<Session, [Accessor<Editor | null>, Setter<Editor | null>]>();

/** The text that is being typed in, if any. */
export function openEditor(session: Session) {
  const known = open.get(session);
  if (known) return known;
  const signal = createSignal<Editor | null>(null);
  open.set(session, signal);
  return signal;
}

/** How tall the box must be for all of the text, in slide pixels. */
function heightOf(text: HTMLElement) {
  const first = text.firstElementChild as HTMLElement | null;
  const last = text.lastElementChild as HTMLElement | null;
  if (!first || !last) return 0;
  const padding = first.offsetTop - text.offsetTop;
  return last.offsetTop - text.offsetTop + last.offsetHeight + padding;
}

/**
 * Makes the boxes of texts tall enough for all of their text, as part of the
 * step of undo before it: after a larger font, a narrower box, a new list.
 */
export function fitText(session: Session, ids: string[]) {
  const deck = session.deck();
  const ops: Op[] = ids.flatMap((id) => {
    const block = deck.slides[slideOf(deck, id) ?? ""]?.blocks[id];
    const text = document.querySelector<HTMLElement>(`[data-block="${CSS.escape(id)}"] > .text`);
    if (!isPlaced(block) || block.content.type !== "text" || !text) return [];
    const h = heightOf(text);
    return h > block.box.h ? [{ t: "set", id, path: "box", value: { ...block.box, h } }] : [];
  });
  if (ops.length > 0) session.commit(ops, { joins: true });
}

/**
 * A text while it is typed in. What is typed lands in the deck after a pause,
 * before anything else is pressed, and when the typing ends, however it ends.
 */
export function Typing(props: {
  session: Session;
  id: string;
  content: TextContent;
  inset: boolean;
  style: JSX.CSSProperties;
}) {
  const { session, id } = props;
  const [, setOpen] = openEditor(session);
  const paras = createMemo(() => props.content.paras, undefined, { equals: same });
  let element!: HTMLDivElement;
  let editor: Editor;
  let isPending = false;
  let isStretched = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function blockNow() {
    const deck = session.deck();
    const block = deck.slides[slideOf(deck, id) ?? ""]?.blocks[id];
    return isPlaced(block) ? block : undefined;
  }

  function stretch() {
    const block = blockNow();
    if (!block) return;
    const h = heightOf(element);
    if (h > block.box.h) session.setPreview({ [id]: { ...block.box, h } });
    else if (isStretched) session.setPreview(null);
    isStretched = h > block.box.h;
  }

  function land(ops: Op[]) {
    batch(() => {
      if (isStretched) session.setPreview(null);
      isStretched = false;
      isPending = false;
      session.commit(ops);
    });
  }

  function save() {
    clearTimeout(timer);
    const block = blockNow();
    if (!isPending || !block) return;
    const value = editor.paras();
    if (same((block.content as TextContent).paras, value)) {
      land([]);
      return;
    }
    const h = heightOf(element);
    const grown: Op[] =
      h > block.box.h ? [{ t: "set", id, path: "box", value: { ...block.box, h } }] : [];
    land([{ t: "set", id, path: "content/paras", value }, ...grown]);
  }

  /** Undo and redo stay in the text while they change it. A step about something else ends the typing. */
  function stepUnlessElsewhere(can: boolean, step: () => void) {
    if (!can) return;
    const before = blockNow()?.content;
    step();
    const after = blockNow()?.content;
    if (after && after === before) session.stopEditing();
  }

  /** An emptied text waits, so that deleting it is one step together with its last characters. */
  const saveUnlessEmptied = () => !isBlank(editor.paras()) && save();

  function finish() {
    if (!isBlank(editor.paras())) {
      save();
      return;
    }
    clearTimeout(timer);
    if (!blockNow()) return;
    land([{ t: "del", id }]);
    if (session.selection().includes(id))
      session.select(session.selection().filter((other) => other !== id));
  }

  onMount(() => {
    editor = createEditor(element, untrack(paras), {
      onChange() {
        isPending = true;
        stretch();
        clearTimeout(timer);
        timer = setTimeout(saveUnlessEmptied, PAUSE_MS);
      },
      onStep: saveUnlessEmptied,
      onUndo() {
        save();
        stepUnlessElsewhere(session.canUndo(), session.undo);
      },
      onRedo() {
        save();
        stepUnlessElsewhere(session.canRedo(), session.redo);
      },
      onEscape: () => session.stopEditing(),
    });
    setOpen(editor);

    const pressedOutside = (event: PointerEvent) =>
      !element.contains(event.target as Node) && saveUnlessEmptied();
    window.addEventListener("pointerdown", pressedOutside, true);
    onCleanup(() =>
      untrack(() => {
        window.removeEventListener("pointerdown", pressedOutside, true);
        batch(() => {
          finish();
          setOpen(null);
        });
        editor.destroy();
      }),
    );

    createEffect(
      on(session.editing, (text) => {
        if (text?.id === id) editor.focus(text.caret);
      }),
    );
    createEffect(
      on(
        paras,
        (now) => {
          if (same(now, editor.paras())) return;
          clearTimeout(timer);
          isPending = false;
          editor.show(now);
        },
        { defer: true },
      ),
    );
  });

  return (
    <div ref={element} class="text typing" classList={{ inset: props.inset }} style={props.style} />
  );
}
