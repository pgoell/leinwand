import { type Accessor, batch, createSignal } from "solid-js";
import {
  apply,
  type Deck,
  type Entry,
  type Op,
  type Refusal,
  replay,
  type Tx,
  undo as undoOf,
} from "../deck/index.js";
import type {
  ClientMessage,
  Link,
  Note,
  NoteState,
  Presence,
  ServerMessage,
  Who,
} from "../live/index.ts";

/** Something the person must be told: a change that did not land, and why. */
export type Notice = { id: string; text: string };
/** A block that someone else changed, and when. */
export type Touch = { block: string; actor: string; at: number };

/**
 * A change that shows here before the room has said anything. `guess` marks
 * one that is never sent: what an undo will look like once the room has done it.
 */
type Pending = { tx: Tx; after: Deck; entries: Entry[]; guess?: string };
type Sent = Extract<ClientMessage, { type: "tx" | "undo" | "note" | "forget" }>;
/**
 * A step of undo: the transactions to take back. While the room still works on
 * the undo that made them, the step names that undo; its guess has the same id.
 */
type Step = { txs?: string[]; of?: string };

const TOUCHES_KEPT = 40;

const isWaiting = (note: NoteState, id: string) => note.id === id && note.state === "waiting";

/**
 * A deck that is changed here and in a room at once. A change shows at once
 * and is kept until the room says it is saved; while the way to the room is
 * broken, changes wait and are sent again when it is back.
 *
 * @param onChange called after the deck that is shown has changed
 */
export function createSync(start: Deck, who: Who, link: Link, onChange: () => void) {
  let confirmed = start;
  const log: Entry[] = [];
  let pending: Pending[] = [];
  let outbox: Sent[] = [];
  let isReady = false;
  let holds: string[] = [];
  let canJoin = false;
  const undoing = new Map<string, Step>();
  const asked = new Map<string, Step>();

  const [deck, setDeck] = createSignal(start);
  const [done, setDone] = createSignal<Step[]>([]);
  const [undone, setUndone] = createSignal<Step[]>([]);
  const [isOnline, setOnline] = createSignal(false);
  const [waiting, setWaiting] = createSignal(0);
  const [notices, setNotices] = createSignal<Notice[]>([]);
  const [people, setPeople] = createSignal<Presence[]>([]);
  const [notes, setNotes] = createSignal<NoteState[]>([]);
  const [touched, setTouched] = createSignal<Touch[]>([]);

  function show() {
    setDeck(pending.at(-1)?.after ?? confirmed);
    setWaiting(outbox.length);
    onChange();
  }

  /** A transaction on top of a deck, as it looks here. */
  function over(base: Deck, tx: Tx, guess?: string): Pending & { refused: Refusal[] } {
    const { deck: after, entry, refused } = apply(base, { ...tx, base: base.version }, []);
    return { tx, after, entries: entry ? [entry] : [], refused, ...(guess && { guess }) };
  }

  function rebuild() {
    let base = confirmed;
    pending = pending.map(({ tx, guess }) => {
      const next = over(base, tx, guess);
      base = next.after;
      return next;
    });
  }

  /** Takes pending changes away. What is shown stays the very same deck if none was among them. */
  function drop(isIt: (each: Pending) => boolean) {
    const left = pending.filter((each) => !isIt(each));
    if (left.length === pending.length) return;
    pending = left;
    rebuild();
  }

  function post(message: Sent) {
    outbox.push(message);
    if (isReady) link.send(message);
  }

  const settle = (isIt: (message: Sent) => boolean) => {
    outbox = outbox.filter((message) => !isIt(message));
  };

  /** A refusal in words for the person: who was first, if the room knows them by name. */
  function inWords({ why, by, message }: Refusal) {
    const name = people().find(({ actor }) => actor === by)?.name ?? "Someone else";
    if (why === "stale" && by) return `${name} changed the same thing first.`;
    if (why === "locked" && by) return `${name} is typing in or moving it right now.`;
    return message;
  }

  /** The notes the room knows, and after them those it has not heard of yet. */
  function showNotes(known: NoteState[]) {
    const unsent = outbox.flatMap((sent): NoteState[] =>
      sent.type === "note" ? [{ ...sent.note, from: who.actor, state: "waiting" }] : [],
    );
    setNotes([...known, ...unsent.filter(({ id }) => !known.some((note) => note.id === id))]);
  }

  function notice(refused: Refusal[]) {
    const texts = [...new Set(refused.map(inWords))];
    if (texts.length === 0) return;
    const text = `A change did not land. ${texts.join(" ")}`;
    setNotices((all) => [...all, { id: crypto.randomUUID(), text }]);
  }

  /** What someone else did: where, and whether it answers a note of this person. */
  function fromOthers({ tx }: Entry) {
    const at = Date.now();
    const touches = tx.ops.map((op) => ({ block: op.id, actor: tx.actor ?? "", at }));
    setTouched((all) => [...all, ...touches].slice(-TOUCHES_KEPT));
    const step = typeof tx.note === "string" ? asked.get(tx.note) : undefined;
    if (!step?.txs || typeof tx.note !== "string") return;
    if (done().includes(step)) {
      step.txs.push(tx.id);
    } else {
      const fresh: Step = { txs: [tx.id] };
      asked.set(tx.note, fresh);
      setDone((steps) => [...steps, fresh]);
    }
    setUndone([]);
  }

  function landed(entry: Entry) {
    const { tx } = entry;
    log.push(entry);
    settle((message) => message.type === "tx" && message.tx.id === tx.id);
    const first = pending[0];
    if (first?.tx.id === tx.id && first.after.version === entry.version) {
      confirmed = first.after;
      pending = pending.slice(1);
      return;
    }
    confirmed = replay(confirmed, [entry]);
    pending = pending.filter((each) => each.tx.id !== tx.id);
    rebuild();
    if (tx.actor !== who.actor) fromOthers(entry);
  }

  type Heard<T extends ServerMessage["type"]> = (
    message: Extract<ServerMessage, { type: T }>,
  ) => void;
  const heard: { [T in ServerMessage["type"]]: Heard<T> } = {
    welcome(message) {
      if (message.deck) {
        confirmed = message.deck;
        log.length = 0;
        rebuild();
      }
      for (const entry of message.entries ?? []) landed(entry);
      isReady = true;
      for (const waitingOne of outbox) link.send(waitingOne);
      link.send({ type: "hold", blocks: holds });
    },
    entry: (message) => landed(message.entry),
    refused(message) {
      settle((sent) => sent.type === "tx" && sent.tx.id === message.tx);
      drop(({ tx }) => tx.id === message.tx);
      setDone((steps) =>
        steps.filter((step) => {
          step.txs = step.txs?.filter((id) => id !== message.tx);
          return step.txs?.length !== 0;
        }),
      );
      notice(message.refused);
    },
    undone(message) {
      settle((sent) => sent.type === "undo" && sent.id === message.id);
      drop(({ guess }) => guess === message.id);
      const step = undoing.get(message.id);
      undoing.delete(message.id);
      if (step) step.txs = message.txs;
      notice(message.refused);
    },
    people: (message) => setPeople(message.people.filter(({ actor }) => actor !== who.actor)),
    notes(message) {
      const mine = message.notes.filter(({ from }) => from === who.actor);
      settle((sent) => sent.type === "note" && mine.some(({ id }) => id === sent.note.id));
      settle((sent) => sent.type === "forget" && !mine.some((note) => isWaiting(note, sent.note)));
      showNotes(mine);
    },
  };

  function hear(message: ServerMessage) {
    batch(() => {
      (heard[message.type] as Heard<typeof message.type>)(message);
      show();
    });
  }

  const shownEntries = () => [...log, ...pending.flatMap(({ entries }) => entries)];

  /**
   * What the deck will look like once the room has taken these transactions
   * back: one change for each, named after the undo `id` so that a redo finds it.
   */
  function guess(id: string, txs: string[]): Pending[] {
    let after = deck();
    const known = shownEntries();
    const guesses: Pending[] = [];
    for (const txId of txs.toReversed()) {
      const version = known.find((entry) => entry.tx.id === txId)?.version;
      if (version === undefined) continue;
      const tx = { ...undoOf(after, known, version, who.actor).tx, id: `${id}:${guesses.length}` };
      const result = apply(after, tx, known);
      if (!result.entry) continue;
      after = result.deck;
      known.push(result.entry);
      guesses.push({ tx, after, entries: [result.entry], guess: id });
    }
    return guesses;
  }

  /** The transactions of a step, or the guesses of the undo that will make them. */
  const txsOf = (step: Step) =>
    step.txs ??
    shownEntries()
      .map((entry) => entry.tx.id)
      .filter((txId) => txId.startsWith(`${step.of}:`));

  function takeBack(from: Accessor<Step[]>, setFrom: typeof setDone, setTo: typeof setDone) {
    const step = from().at(-1);
    canJoin = false;
    if (step === undefined) return;
    const id = crypto.randomUUID();
    batch(() => {
      const shown = guess(id, txsOf(step));
      const back: Step = { of: id };
      undoing.set(id, back);
      setFrom((steps) => steps.slice(0, -1));
      setTo((steps) => [...steps, back]);
      pending.push(...shown);
      post(step.txs ? { type: "undo", id, txs: step.txs } : { type: "undo", id, of: step.of });
      show();
    });
  }

  return {
    deck,
    /** Opens the way to the room. Call it once, when `onChange` may be called. */
    connect() {
      link.listen(hear);
      link.watch((isOpen) => {
        setOnline(isOpen);
        isReady = false;
        if (isOpen) link.send({ type: "hello", who, version: confirmed.version });
      });
    },
    /**
     * @param joins the change belongs to the commit right before it, if that one changed something
     */
    commit(ops: Op[], joins = false): Refusal[] {
      const tx: Tx = {
        id: crypto.randomUUID(),
        actor: who.actor,
        base: confirmed.version,
        ops,
        onStale: "refuse",
      };
      const { refused, ...next } = over(deck(), tx);
      const joined = joins && canJoin ? done().at(-1) : undefined;
      canJoin = next.entries.length > 0;
      if (!canJoin) return refused;
      batch(() => {
        pending.push(next);
        if (joined?.txs) joined.txs.push(tx.id);
        else setDone((steps) => [...steps, { txs: [tx.id] }]);
        setUndone([]);
        post({ type: "tx", tx });
        show();
      });
      return refused;
    },
    undo: () => takeBack(done, setDone, setUndone),
    redo: () => takeBack(undone, setUndone, setDone),
    canUndo: () => done().length > 0,
    canRedo: () => undone().length > 0,

    /** Says which blocks the person is typing in or moving, so that nobody else changes them. */
    hold(blocks: string[]) {
      if (blocks.join() === holds.join()) return;
      holds = blocks;
      if (isReady) link.send({ type: "hold", blocks });
    },
    /** Takes back a note that no agent has taken yet. */
    forget(noteId: string) {
      const isUnsent = outbox.some((sent) => sent.type === "note" && sent.note.id === noteId);
      batch(() => {
        if (isUnsent) settle((sent) => sent.type === "note" && sent.note.id === noteId);
        else post({ type: "forget", note: noteId });
        showNotes(notes().filter((note) => !isWaiting(note, noteId)));
        setWaiting(outbox.length);
      });
    },
    ask(note: Note) {
      asked.set(note.id, { txs: [] });
      batch(() => {
        post({ type: "note", note });
        showNotes(notes());
        setWaiting(outbox.length);
      });
    },

    /** Whether the last step of undo is what an agent did for this note. */
    isLastStep(noteId: string) {
      const last = done().at(-1);
      return last !== undefined && last === asked.get(noteId);
    },

    isOnline,
    waiting,
    notices,
    dismiss: (id: string) => setNotices((all) => all.filter((each) => each.id !== id)),
    people,
    notes,
    touched,
  };
}
