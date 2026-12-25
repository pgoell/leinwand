import {
  apply,
  changedBy,
  type Deck,
  type Entry,
  type Refusal,
  type Tx,
  undo as undoOf,
} from "../deck/index.js";
import type { Note, NoteState, Presence, Who } from "./protocol.ts";

type Outcome = { entry?: Entry; refused: Refusal[] };

/**
 * One deck that several writers change at once. It puts their transactions in
 * order through `apply`, answers a transaction it has seen with what it said
 * before, and refuses a change to a block that a person holds.
 */
export function createRoom(start: Deck) {
  let deck = start;
  const log: Entry[] = [];
  const outcomes = new Map<string, Outcome>();
  const undone = new Map<string, { txs: string[]; refused: Refusal[] }>();
  const people = new Map<string, Presence>();
  const notes: NoteState[] = [];

  /** The refusal for an operation on a block that someone else is typing in or moving. */
  function heldBy(tx: Tx): Refusal[] {
    return tx.ops.flatMap((op) => {
      const ids = new Set(changedBy(deck, op).map(({ id }) => id));
      const holder = [...people.values()].find(
        (other) => other.actor !== tx.actor && other.holds.some((id) => ids.has(id)),
      );
      if (!holder) return [];
      const block = holder.holds.find((id) => ids.has(id));
      const message = `${holder.name} is typing in or moving ${JSON.stringify(block)} right now. Try again when they are done.`;
      return [{ op, why: "locked", message, by: holder.actor }];
    });
  }

  /** A refusal that names the one who was first as people know them, not by the id of their connection. */
  function byName(refusal: Refusal): Refusal {
    const name = people.get(refusal.by ?? "")?.name;
    if (!name || !refusal.by) return refusal;
    return { ...refusal, message: refusal.message.replace(refusal.by, name) };
  }

  function land(tx: Tx): Outcome {
    const held = heldBy(tx);
    if (held.length > 0) return { refused: held };
    try {
      const result = apply(deck, tx, log);
      if (result.entry) {
        deck = result.deck;
        log.push(result.entry);
      }
      return { entry: result.entry, refused: result.refused.map(byName) };
    } catch (error) {
      const message = `${(error as Error).message}. Read the deck again and build on its version.`;
      return { refused: tx.ops.map((op) => ({ op, why: "stale", message })) };
    }
  }

  return {
    deck: () => deck,

    /** The entries after a version, or undefined if the room no longer has all of them. */
    since(version: number) {
      const later = log.filter((entry) => entry.version > version);
      return version <= deck.version && later.length === deck.version - version ? later : undefined;
    },

    /** Does a transaction. One that was held back may come again under the same id. */
    submit(tx: Tx): Outcome {
      const known = outcomes.get(tx.id);
      if (known) return known;
      const outcome = land(tx);
      if (outcome.entry || !outcome.refused.some(({ why }) => why === "locked"))
        outcomes.set(tx.id, outcome);
      return outcome;
    },

    /**
     * Takes back transactions, the last one first: those with the ids `txs`, or
     * those that the earlier undo `of` made.
     *
     * @param id names this request, so that it can come again without being done twice.
     *   The transactions that take back are named after it, `id:0`, `id:1` and so on, so
     *   that the one who asked knows them before the answer comes.
     * @returns the entries that took them back, and what could not be taken back
     */
    undo(actor: string, id: string, what: { txs?: string[]; of?: string }) {
      const known = undone.get(id);
      if (known) return { entries: [], ...known };
      const txs = what.txs ?? undone.get(what.of ?? "")?.txs ?? [];
      const entries: Entry[] = [];
      const refused: Refusal[] = [];
      for (const txId of txs.toReversed()) {
        const version = log.find((entry) => entry.tx.id === txId)?.version;
        if (version === undefined) continue;
        const back = undoOf(deck, log, version, actor);
        const outcome = land({ ...back.tx, id: `${id}:${entries.length}` });
        refused.push(...back.refused, ...outcome.refused);
        if (outcome.entry) entries.push(outcome.entry);
      }
      const result = { txs: entries.map((entry) => entry.tx.id), refused };
      undone.set(id, result);
      return { entries, ...result };
    },

    /** Says that someone is there, and which blocks they hold. */
    hold(who: Who, blocks: string[]) {
      if (who.kind !== "viewer") people.set(who.actor, { ...who, holds: blocks });
    },
    leave(actor: string) {
      people.delete(actor);
    },
    people: () => [...people.values()],

    notes: () => notes,
    ask(from: string, note: Note) {
      if (!notes.some(({ id }) => id === note.id)) notes.push({ ...note, from, state: "waiting" });
    },
    /** Takes back a note that no agent has yet. */
    forget(from: string, noteId: string) {
      const at = notes.findIndex((note) => note.id === noteId && note.from === from);
      if (notes[at]?.state === "waiting") notes.splice(at, 1);
    },
    /** Gives the oldest note that nobody has to an agent. */
    take(by: Who) {
      const note = notes.find(({ state }) => state === "waiting");
      if (note) Object.assign(note, { state: "taken", by });
      return note;
    },
    answer(noteId: string, by: Who, text: string) {
      const note = notes.find(({ id }) => id === noteId);
      if (note) Object.assign(note, { state: "answered", by, answer: text });
      return note;
    },
  };
}

export type Room = ReturnType<typeof createRoom>;
