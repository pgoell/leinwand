import { type Accessor, batch, createSignal } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import {
  apply,
  type Box,
  type Deck,
  type Entry,
  type Op,
  type Refusal,
  type Tx,
  undo as undoOf,
} from "../deck/index.js";
import { slideOf } from "./content.ts";

export * from "./content.ts";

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
};

export function createSession(start: Deck, actor = "person"): Session {
  const [deck, setDeck] = createSignal(start);
  const log: Entry[] = [];
  const [done, setDone] = createSignal<number[][]>([]);
  const [undone, setUndone] = createSignal<number[][]>([]);
  let canJoin = false;
  const [openSlide, setOpenSlide] = createSignal<string | null>(null);
  const [selection, setSelection] = createSignal<string[]>([]);
  const [editing, setEditing] = createSignal<{ id: string; caret: Caret } | null>(null);
  const [preview, setPreview] = createStore<Record<string, Box | undefined>>({});

  function land(tx: Tx) {
    const result = apply(deck(), tx, log);
    if (result.entry) {
      log.push(result.entry);
      setDeck(result.deck);
    }
    return result;
  }

  function dropWhatIsGone() {
    const slide = openSlide();
    if (slide !== null && !Object.hasOwn(deck().slides, slide)) setOpenSlide(null);
    setSelection(selection().filter((id) => slideOf(deck(), id) === openSlide()));
    const text = editing();
    if (text && slideOf(deck(), text.id) !== openSlide()) setEditing(null);
  }

  function takeBack(from: Accessor<number[][]>, setFrom: typeof setDone, setTo: typeof setDone) {
    const step = from().at(-1);
    canJoin = false;
    if (step === undefined) return;
    batch(() => {
      const back = step.toReversed().flatMap((version) => {
        const { entry } = land(undoOf(deck(), log, version, actor).tx);
        return entry ? [entry.version] : [];
      });
      setFrom((steps) => steps.slice(0, -1));
      if (back.length > 0) setTo((steps) => [...steps, back]);
      dropWhatIsGone();
    });
  }

  return {
    actor,
    deck,
    commit(ops, options) {
      return batch(() => {
        const base = deck().version;
        const { entry, refused } = land({
          id: crypto.randomUUID(),
          actor,
          base,
          ops,
          onStale: "refuse",
        });
        if (entry) {
          const last = options?.joins && canJoin ? done().at(-1) : undefined;
          setDone((steps) =>
            last ? [...steps.slice(0, -1), [...last, entry.version]] : [...steps, [entry.version]],
          );
          setUndone([]);
        }
        canJoin = entry !== undefined;
        return refused;
      });
    },
    undo: () => takeBack(done, setDone, setUndone),
    redo: () => takeBack(undone, setUndone, setDone),
    canUndo: () => done().length > 0,
    canRedo: () => undone().length > 0,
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
      });
    },
    editing,
    edit(id, caret = "end") {
      batch(() => {
        setSelection([id]);
        setEditing({ id, caret });
      });
    },
    stopEditing: () => setEditing(null),
    preview,
    setPreview: (boxes) => setPreview(reconcile(boxes ?? {})),
  };
}
