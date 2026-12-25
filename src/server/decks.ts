import { mkdir, rename } from "node:fs/promises";
import type { ServerWebSocket } from "bun";
import { type Deck, isId, parseDeck } from "../deck/index.js";
import {
  type ClientMessage,
  createRoom,
  hear,
  type Room,
  type ServerMessage,
  type Who,
} from "../live/index.ts";

export type Seat = { live: Live; who?: Who };
export type Live = {
  id: string;
  room: Room;
  seats: Set<ServerWebSocket<Seat>>;
  /** Agents that wait for a note. */
  waiters: Set<() => void>;
  /** Agents have no connection, so one counts as there for a while after each call. */
  agents: Map<string, ReturnType<typeof setTimeout>>;
  saving?: ReturnType<typeof setTimeout>;
};

const SAVE_AFTER_MS = 50;
const AGENT_STAYS_MS = 120_000;

/**
 * The open decks. Each is a room in memory and a file in `folder` that is
 * written a moment after the deck changed.
 */
export function createDecks(folder: string) {
  const open = new Map<string, Promise<Live | undefined>>();
  const file = (id: string) => `${folder}/${id}.json`;

  async function load(id: string, make?: () => Deck): Promise<Live | undefined> {
    const saved = Bun.file(file(id));
    const deck = (await saved.exists()) ? parseDeck(await saved.json()) : make?.();
    if (!deck) return undefined;
    return { id, room: createRoom(deck), seats: new Set(), waiters: new Set(), agents: new Map() };
  }

  async function save(live: Live) {
    live.saving = undefined;
    await mkdir(folder, { recursive: true });
    await Bun.write(`${file(live.id)}.tmp`, JSON.stringify(live.room.deck()));
    await rename(`${file(live.id)}.tmp`, file(live.id));
  }

  function toAll(live: Live, message: ServerMessage) {
    const text = JSON.stringify(message);
    for (const seat of live.seats) seat.send(text);
    if (message.type === "entry") live.saving ??= setTimeout(() => save(live), SAVE_AFTER_MS);
    if (message.type === "notes") for (const wake of live.waiters) wake();
  }

  function say(
    live: Live,
    answers: { back: ServerMessage[]; all: ServerMessage[] },
    to?: ServerWebSocket<Seat>,
  ) {
    for (const message of answers.all) toAll(live, message);
    for (const message of answers.back) to?.send(JSON.stringify(message));
  }

  const people = (live: Live): ServerMessage => ({ type: "people", people: live.room.people() });

  return {
    /**
     * @param make the deck to start with if there is none of this id yet
     */
    get(id: string, make?: () => Deck) {
      if (!isId(id)) return Promise.resolve(undefined);
      const known = open.get(id);
      if (known) return known;
      const loading = load(id, make);
      open.set(id, loading);
      loading.then((live) => !live && open.delete(id));
      return loading;
    },
    say,

    /** One message from a browser. */
    heard(seat: ServerWebSocket<Seat>, message: ClientMessage) {
      if (message.type === "hello")
        seat.data.who = {
          ...message.who,
          kind: message.who.kind === "viewer" ? "viewer" : "person",
        };
      const { live, who } = seat.data;
      if (who) say(live, hear(live.room, who, message), seat);
    },
    left(seat: ServerWebSocket<Seat>) {
      const { live, who } = seat.data;
      live.seats.delete(seat);
      if (!who) return;
      live.room.leave(who.actor);
      say(live, { back: [], all: [people(live)] });
    },

    /** Says that an agent is at work in a deck. */
    seen(live: Live, who: Who) {
      clearTimeout(live.agents.get(who.actor));
      const isNew = !live.agents.has(who.actor);
      live.agents.set(
        who.actor,
        setTimeout(() => {
          live.agents.delete(who.actor);
          live.room.leave(who.actor);
          say(live, { back: [], all: [people(live)] });
        }, AGENT_STAYS_MS),
      );
      if (!isNew) return;
      live.room.hold(who, []);
      say(live, { back: [], all: [people(live)] });
    },

    /** Writes every deck that has changed since it was last written. */
    async flush() {
      for (const loading of open.values()) {
        const live = await loading;
        if (!live?.saving) continue;
        clearTimeout(live.saving);
        await save(live);
      }
    },
  };
}

export type Decks = ReturnType<typeof createDecks>;
