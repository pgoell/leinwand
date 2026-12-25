import type { ClientMessage, ServerMessage, Who } from "./protocol.ts";
import type { Room } from "./room.ts";

/**
 * What a room says to one message of one client.
 *
 * @returns `all` for everyone in the room, the sender included, and after that `back` for the sender
 */
export function hear(
  room: Room,
  who: Who,
  message: ClientMessage,
): { back: ServerMessage[]; all: ServerMessage[] } {
  const people = (): ServerMessage => ({ type: "people", people: room.people() });
  if (message.type === "hello") {
    room.hold(who, []);
    const entries = room.since(message.version);
    const welcome: ServerMessage = entries
      ? { type: "welcome", entries }
      : { type: "welcome", deck: room.deck() };
    return { back: [welcome, { type: "notes", notes: room.notes() }], all: [people()] };
  }
  if (message.type === "tx") {
    const { entry, refused } = room.submit({ ...message.tx, actor: who.actor });
    return {
      back: entry && refused.length === 0 ? [] : [{ type: "refused", tx: message.tx.id, refused }],
      all: entry ? [{ type: "entry", entry }] : [],
    };
  }
  if (message.type === "undo") {
    const { entries, txs, refused } = room.undo(who.actor, message.id, message);
    return {
      back: [{ type: "undone", id: message.id, txs, refused }],
      all: entries.map((entry) => ({ type: "entry", entry })),
    };
  }
  if (message.type === "hold") {
    room.hold(who, message.blocks);
    return { back: [], all: [people()] };
  }
  if (message.type === "forget") room.forget(who.actor, message.note);
  else room.ask(who.actor, message.note);
  return { back: [], all: [{ type: "notes", notes: room.notes() }] };
}
