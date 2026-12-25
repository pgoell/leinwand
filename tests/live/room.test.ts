import { expect, test } from "vitest";
import type { Tx } from "../../src/deck/index.js";
import { createRoom, hear, type Who } from "../../src/live/index.ts";
import { sampleDeck } from "../../src/sample/index.ts";

const ann: Who = { actor: "ann", name: "Ann", kind: "person" };
const bot: Who = { actor: "bot", name: "Bot", kind: "agent" };
const box = { x: 1, y: 2, w: 3, h: 4 };
let count = 0;
const tx = (actor: string, base: number, id: string, path = "box", value: unknown = box): Tx => ({
  id: `t${++count}`,
  actor,
  base,
  ops: [{ t: "set", id, path, value }],
  onStale: "refuse",
});

test("two writers on two blocks both land, in the order they came", () => {
  const room = createRoom(sampleDeck());
  expect(room.submit(tx("ann", 0, "s2b1")).entry?.version).toBe(1);
  expect(room.submit(tx("bot", 0, "s2b2")).entry?.version).toBe(2);
  expect(room.deck().slides.s2?.blocks.s2b1?.box).toEqual(box);
  expect(room.deck().slides.s2?.blocks.s2b2?.box).toEqual(box);
});

test("a write over a change the writer has not seen is refused, and says by whom", () => {
  const room = createRoom(sampleDeck());
  room.submit(tx("ann", 0, "s2b1"));
  const { entry, refused } = room.submit(tx("bot", 0, "s2b1", "box", { ...box, x: 9 }));
  expect(entry).toBeUndefined();
  expect(refused.map(({ why, by }) => [why, by])).toEqual([["stale", "ann"]]);
});

test("a transaction that comes twice lands once", () => {
  const room = createRoom(sampleDeck());
  const same = tx("ann", 0, "s2b1");
  expect(room.submit(same).entry?.version).toBe(1);
  expect(room.submit(same).entry?.version).toBe(1);
  expect(room.deck().version).toBe(1);
});

test("a block that a person holds is refused to others with the reason, and lands once it is free", () => {
  const room = createRoom(sampleDeck());
  room.hold(ann, ["s2b1"]);
  const change = tx("bot", 0, "s2b1", "content/color", "#ff0000");
  const { entry, refused } = room.submit(change);
  expect(entry).toBeUndefined();
  expect(refused[0]?.why).toBe("locked");
  expect(refused[0]?.message).toBe(
    'Ann is typing in or moving "s2b1" right now. Try again when they are done.',
  );
  expect(room.submit(tx("ann", 0, "s2b1")).entry?.version).toBe(1);
  expect(room.submit(tx("bot", 0, "s2b2")).entry?.version).toBe(2);

  room.hold(ann, []);
  expect(room.submit(change).entry?.version).toBe(3);
});

test("deleting a slide is refused while a person holds a block on it", () => {
  const room = createRoom(sampleDeck());
  room.hold(ann, ["s2b1"]);
  const gone: Tx = {
    id: "gone",
    actor: "bot",
    base: 0,
    ops: [{ t: "del", id: "s2" }],
    onStale: "refuse",
  };
  expect(room.submit(gone).refused[0]?.why).toBe("locked");
});

test("a transaction that builds on a version the room no longer has is refused, not thrown", () => {
  const restarted = createRoom({ ...sampleDeck(), version: 7 });
  const { entry, refused } = restarted.submit(tx("ann", 3, "s2b1"));
  expect(entry).toBeUndefined();
  expect(refused[0]?.why).toBe("stale");
  expect(refused[0]?.message).toContain("Read the deck again");
  expect(restarted.since(3)).toBeUndefined();
  expect(restarted.since(7)).toEqual([]);
});

test("an undo takes back several transactions as entries named after the request, once", () => {
  const room = createRoom(sampleDeck());
  const before = room.deck().slides;
  const first = tx("bot", 0, "s2b1");
  const second = tx("bot", 1, "s2b2");
  room.submit(first);
  room.submit(second);
  const { entries, txs } = room.undo("ann", "u1", { txs: [first.id, second.id] });
  expect(txs).toEqual(["u1:0", "u1:1"]);
  expect(entries.map((entry) => entry.tx.undoes)).toEqual([2, 1]);
  expect(room.deck().slides).toEqual(before);
  expect(room.undo("ann", "u1", { txs: [first.id, second.id] }).entries).toEqual([]);

  room.undo("ann", "u2", { of: "u1" });
  expect(room.deck().slides.s2?.blocks.s2b2?.box).toEqual(box);
});

test("a note waits for an agent, and its answer comes back to the one who wrote it", () => {
  const room = createRoom(sampleDeck());
  hear(room, ann, { type: "hello", who: ann, version: 0 });
  hear(room, ann, {
    type: "note",
    note: { id: "n1", text: "Shorter", slide: "s2", blocks: ["s2b6"] },
  });
  expect(room.take(bot)).toMatchObject({ id: "n1", from: "ann", state: "taken", by: bot });
  expect(room.take(bot)).toBeUndefined();
  room.answer("n1", bot, "Done");
  expect(room.notes()[0]).toMatchObject({ state: "answered", answer: "Done" });
});

test("a note that nobody has taken can be taken back, and one that an agent has cannot", () => {
  const room = createRoom(sampleDeck());
  hear(room, ann, { type: "hello", who: ann, version: 0 });
  const note = (id: string) => ({ id, text: "Shorter", slide: "s2", blocks: [] });
  hear(room, ann, { type: "note", note: note("n1") });
  hear(room, ann, { type: "note", note: note("n2") });
  expect(room.take(bot)?.id).toBe("n1");
  hear(room, ann, { type: "forget", note: "n1" });
  hear(room, ann, { type: "forget", note: "n2" });
  expect(room.notes().map(({ id }) => id)).toEqual(["n1"]);
  expect(room.take(bot)).toBeUndefined();
});

test("a refusal names the one who was first as people know them", () => {
  const room = createRoom(sampleDeck());
  room.hold({ actor: "cli-123", name: "Alice", kind: "agent" }, []);
  room.submit(tx("cli-123", 0, "s2b1"));
  const { refused } = room.submit(tx("bot", 0, "s2b1", "box", { ...box, x: 9 }));
  expect(refused[0]?.message).toBe("Changed in version 1 by Alice");
});
