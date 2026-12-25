import type { Deck, Entry, Refusal, Tx } from "../deck/index.js";

/**
 * Someone in a deck: one browser tab, one agent, or a viewer, which only looks
 * (the server's camera) and is not shown to the others.
 */
export type Who = { actor: string; name: string; kind: "person" | "agent" | "viewer" };

/** Who is there, and the blocks a person is typing in or moving right now. */
export type Presence = Who & { holds: string[] };

/** What a person asks an agent to do with the blocks they selected. */
export type Note = { id: string; text: string; slide: string; blocks: string[] };

/** A note on its way: nobody has it yet, an agent took it, or the agent has answered. */
export type NoteState = Note & {
  from: string;
  state: "waiting" | "taken" | "answered";
  by?: Who;
  answer?: string;
};

/**
 * `undo` takes back the transactions `txs`, or those that the earlier undo `of` made.
 * `forget` takes a note back that no agent has taken yet.
 */
export type ClientMessage =
  | { type: "hello"; who: Who; version: number }
  | { type: "tx"; tx: Tx }
  | { type: "undo"; id: string; txs?: string[]; of?: string }
  | { type: "hold"; blocks: string[] }
  | { type: "note"; note: Note }
  | { type: "forget"; note: string };

/**
 * `welcome` brings the entries after the version the client said it has, or
 * the whole deck if the server no longer has them. An `entry` goes to everyone,
 * also to the one who wrote it: that is how a writer learns it is saved.
 * `refused` says that a transaction did not land, or not all of it; its list is
 * empty if the transaction changed nothing.
 */
export type ServerMessage =
  | { type: "welcome"; deck?: Deck; entries?: Entry[] }
  | { type: "entry"; entry: Entry }
  | { type: "refused"; tx: string; refused: Refusal[] }
  | { type: "undone"; id: string; txs: string[]; refused: Refusal[] }
  | { type: "people"; people: Presence[] }
  | { type: "notes"; notes: NoteState[] };

/** A way to a room: over a socket, or straight to a room in this process. */
export type Link = {
  send(message: ClientMessage): void;
  /** Called with every message from the room, in order. */
  listen(handler: (message: ServerMessage) => void): void;
  /** Called when the way opens and when it breaks. */
  watch(handler: (isOpen: boolean) => void): void;
};
