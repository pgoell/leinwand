import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  type JSX,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import type { Box } from "../../../deck/index.js";
import type { Session } from "../../../session/index.ts";
import type { View } from "../../canvas/index.tsx";

type FieldState = {
  isOpen: Accessor<boolean>;
  open(): void;
  close(): void;
  /** What is written and not sent. It outlives the field, so that a click elsewhere loses nothing. */
  draft: Accessor<string>;
  setDraft(text: string): void;
  /** The keys that open it, in the words of this computer. */
  shortcut: string;
};

const isMac = /Mac|iP/.test(navigator.platform);

/** Whether the field is open and what is in it. Ctrl+Enter opens it while blocks are selected. */
export function createField(session: Session): FieldState {
  const [isOpen, setOpen] = createSignal(false);
  const [draft, setDraft] = createSignal("");

  function open() {
    session.stopEditing();
    setOpen(session.selection().length > 0);
  }

  function key(event: KeyboardEvent) {
    const isChord = event.key === "Enter" && (isMac ? event.metaKey : event.ctrlKey);
    if (!isChord || event.repeat || event.defaultPrevented) return;
    if (session.editing() !== null || (event.target as Element).closest?.("input, textarea"))
      return;
    event.preventDefault();
    open();
  }
  window.addEventListener("keydown", key);
  onCleanup(() => window.removeEventListener("keydown", key));
  createEffect(() => {
    if (session.selection().length === 0) setOpen(false);
  });

  return {
    isOpen,
    open,
    close: () => setOpen(false),
    draft,
    setDraft,
    shortcut: isMac ? "⌘Enter" : "Ctrl+Enter",
  };
}

const SIZE = { w: 380, h: 60 };
const GAP = 12;
const EDGE = 8;
/** The room that the bar at the selection takes on its side, and the strip at the top where it never goes. */
const BAR = { h: 40, top: 64 };

/** Below the selection, and below the bar too when that has no room above. */
function placeAt(target: Box, window: { w: number; h: number }) {
  const isBarBelow = target.y - GAP - BAR.h < BAR.top;
  const taken = isBarBelow ? BAR.h + EDGE : 0;
  const x = target.x + target.w / 2 - SIZE.w / 2;
  const y = target.y + target.h + GAP + taken;
  return {
    x: Math.round(Math.max(EDGE, Math.min(x, window.w - SIZE.w - EDGE))),
    y: Math.round(Math.max(BAR.top + taken, Math.min(y, window.h - SIZE.h - EDGE - taken))),
  };
}

function around(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));
  return { x, y, w: right - x, h: bottom - y };
}

/** Where a note to an agent is written, at the selected blocks on the side that the bar leaves free. */
export function Field(props: { session: Session; view: View; field: FieldState }): JSX.Element {
  const { session, view, field } = props;
  const place = createMemo(() => {
    const blocks = session.deck().slides[session.openSlide() ?? ""]?.blocks;
    const boxes = session.selection().flatMap((id) => {
      const box = session.preview[id] ?? blocks?.[id]?.box;
      return box ? [box] : [];
    });
    return boxes.length > 0 ? placeAt(view.toScreen(around(boxes)), view.size()) : null;
  });

  function send() {
    const text = field.draft().trim();
    if (!text) return;
    session.ask(text);
    field.setDraft("");
    field.close();
  }

  function key(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === "Escape") field.close();
    else if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) send();
    }
  }

  function Writing() {
    let area!: HTMLTextAreaElement;
    onMount(() => {
      area.focus();
      area.select();
    });
    return (
      <textarea
        ref={area}
        rows={2}
        aria-label="Note to an agent"
        placeholder="Say what should change"
        value={field.draft()}
        onInput={(event) => field.setDraft(event.currentTarget.value)}
        onKeyDown={key}
        onBlur={() => document.activeElement !== area && field.close()}
      />
    );
  }

  return (
    <Show when={field.isOpen() && place()}>
      {(at) => (
        <div
          class="chrome panel note-field"
          style={{
            width: `${SIZE.w}px`,
            height: `${SIZE.h}px`,
            transform: `translate(${at().x}px, ${at().y}px)`,
          }}
        >
          <Writing />
          <button
            type="button"
            disabled={field.draft().trim() === ""}
            title="Send (Enter)"
            onPointerDown={(event) => event.preventDefault()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={send}
          >
            Send
          </button>
        </div>
      )}
    </Show>
  );
}
