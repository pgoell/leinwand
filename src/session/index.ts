import { type Accessor, batch, createSignal } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import type { Box, Deck, Op, Refusal } from "../deck/index.js";
import {
  createRoom,
  type Link,
  localLink,
  type NoteState,
  type Presence,
  type Who,
} from "../live/index.ts";
import { freshId, slideOf } from "./content.ts";
import { createSync, type Notice, type Touch } from "./sync.ts";

export * from "./content.ts";
export type { Notice, Touch } from "./sync.ts";

/** Where the caret goes when a text opens: a place on screen, the end, or around all of it. */
export type Caret = "end" | "all" | { x: number; y: number };

/**
 * One person's open deck: the deck itself, which changes only through `commit`,
 * `undo` and `redo`, and what the person looks at, which is no part of the deck.
 */
export type Session = {
  actor: string;
  deck: Accessor<Deck>;
  /**
   * Makes a change that shows at once and is one step of undo. Returns what was refused.
   *
   * @param options `joins`: the change belongs to the commit right before it, such as a box that
   *   follows its text. If that commit changed nothing, this one is a step of its own.
   */
  commit(ops: Op[], options?: { joins?: boolean }): Refusal[];
  undo(): void;
  redo(): void;
  canUndo: Accessor<boolean>;
  canRedo: Accessor<boolean>;

  /** The slide that is zoomed in, or null in the overview. */
  openSlide: Accessor<string | null>;
  open(slideId: string | null): void;
  /** The selected blocks of the open slide. Selecting anything but the text being typed in ends the typing. */
  selection: Accessor<string[]>;
  select(blockIds: string[]): void;
  /** The text block that is being typed in. It is also the selection. */
  editing: Accessor<{ id: string; caret: Caret } | null>;
  edit(blockId: string, caret?: Caret): void;
  stopEditing(): void;
  /** Where blocks are drawn while a drag or a resize goes on. Not in the deck until the drop. */
  preview: Record<string, Box | undefined>;
  setPreview(boxes: Record<string, Box> | null): void;

  /** False while the way to the server is broken. Editing goes on, and changes wait. */
  isOnline: Accessor<boolean>;
  /** How many changes the server has not saved yet. */
  waiting: Accessor<number>;
  /** Changes that did not land, each with the reason, until the person has seen them. */
  notices: Accessor<Notice[]>;
  dismiss(noticeId: string): void;
  /** The others in this deck: people in other windows, and agents. */
  people: Accessor<Presence[]>;
  /** The blocks that someone else changed lately, the latest last. */
  touched: Accessor<Touch[]>;
  /** The notes this person wrote to an agent, with their answers. All an agent did for one is one step of undo. */
  notes: Accessor<NoteState[]>;
  /** Writes a note to an agent about the selected blocks of the open slide. */
  ask(text: string): void;
  /** Takes back a note that no agent has taken yet. */
  forget(noteId: string): void;
  /** Whether `undo` would now take back what an agent did for this note, and nothing else. */
  undoesNote(noteId: string): boolean;
};

/**
 * @param options `link` leads to the room that holds the deck. Without one the deck lives in this session only.
 */
export function createSession(start: Deck, options: { link?: Link; who?: Who } = {}): Session {
  const who = options.who ?? { actor: `person-${freshId()}`, name: "A person", kind: "person" };
  const [openSlide, setOpenSlide] = createSignal<string | null>(null);
  const [selection, setSelection] = createSignal<string[]>([]);
  const [editing, setEditing] = createSignal<{ id: string; caret: Caret } | null>(null);
  const [preview, setPreview] = createStore<Record<string, Box | undefined>>({});

  function dropWhatIsGone() {
    const deck = sync.deck();
    const slide = openSlide();
    if (slide !== null && !Object.hasOwn(deck.slides, slide)) setOpenSlide(null);
    const left = selection().filter((id) => slideOf(deck, id) === openSlide());
    if (left.length !== selection().length) setSelection(left);
    const text = editing();
    if (text && slideOf(deck, text.id) !== openSlide()) setEditing(null);
    sayHolds();
  }

  const sync = createSync(start, who, options.link ?? localLink(createRoom(start)), () =>
    dropWhatIsGone(),
  );

  function sayHolds() {
    const text = editing();
    sync.hold([...new Set([...(text ? [text.id] : []), ...Object.keys(preview)])]);
  }
  sync.connect();

  return {
    actor: who.actor,
    deck: sync.deck,
    commit: (ops: Op[], commitOptions?: { joins?: boolean }): Refusal[] =>
      sync.commit(ops, commitOptions?.joins),
    undo: sync.undo,
    redo: sync.redo,
    canUndo: sync.canUndo,
    canRedo: sync.canRedo,
    openSlide,
    open(slideId) {
      batch(() => {
        setOpenSlide(slideId);
        dropWhatIsGone();
      });
    },
    selection,
    select(ids) {
      batch(() => {
        const text = editing();
        if (text && !(ids.length === 1 && ids[0] === text.id)) setEditing(null);
        setSelection(ids);
        sayHolds();
      });
    },
    editing,
    edit(id, caret = "end") {
      batch(() => {
        setSelection([id]);
        setEditing({ id, caret });
        sayHolds();
      });
    },
    stopEditing() {
      setEditing(null);
      sayHolds();
    },
    preview,
    setPreview(boxes) {
      setPreview(reconcile(boxes ?? {}));
      sayHolds();
    },
    isOnline: sync.isOnline,
    waiting: sync.waiting,
    notices: sync.notices,
    dismiss: sync.dismiss,
    people: sync.people,
    touched: sync.touched,
    notes: sync.notes,
    forget: sync.forget,
    ask(text) {
      const slide = openSlide();
      if (slide !== null) sync.ask({ id: freshId(), text, slide, blocks: selection() });
    },
    undoesNote: sync.isLastStep,
  };
}
