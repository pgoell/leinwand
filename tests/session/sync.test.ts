import { expect, test } from "vitest";
import { sampleDeck } from "../../src/sample/index.ts";
import { createSession } from "../../src/session/index.ts";
import { createRoom, slowLink } from "../live/slow.ts";

const moved = { x: 500, y: 500, w: 100, h: 100 };
const move = (id: string) => ({ t: "set" as const, id, path: "box", value: moved });

function slowSession() {
  const room = createRoom(sampleDeck());
  const way = slowLink(room);
  const session = createSession(sampleDeck(), { link: way.link });
  way.drain();
  return { room, way, session };
}

test("undo, redo and undo show at once, and stay as they are while the room catches up", () => {
  const { way, session } = slowSession();
  const before = session.deck().slides;
  session.commit([
    { t: "del", id: "s2b2" },
    { t: "del", id: "s2b5" },
  ]);
  const after = session.deck().slides;
  way.drain();
  expect(session.deck().slides).toEqual(after);

  session.undo();
  expect(session.deck().slides).toEqual(before);
  session.redo();
  expect(session.deck().slides).toEqual(after);
  session.undo();
  expect(session.deck().slides).toEqual(before);
  while (way.step()) expect(session.deck().slides).toEqual(before);
  expect([session.canUndo(), session.canRedo(), session.waiting()]).toEqual([false, true, 0]);
  session.redo();
  way.drain();
  expect(session.deck().slides).toEqual(after);
});

test("a commit that is not saved yet can be undone", () => {
  const { way, session } = slowSession();
  const before = session.deck().slides;
  session.commit([move("s1b1")]);
  session.undo();
  expect(session.deck().slides).toEqual(before);
  way.drain();
  expect(session.deck().slides).toEqual(before);
});

test("undo and redo keep showing the right deck however the room's answers fall between them", () => {
  for (let seed = 1; seed <= 300; seed++) {
    let state = seed;
    const random = () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };
    const { way, session } = slowSession();
    const before = session.deck().slides;
    session.commit([
      { t: "del", id: "s2b2" },
      { t: "del", id: "s2b5" },
    ]);
    const after = session.deck().slides;
    let isDone = true;
    for (let turn = 0; turn < 12; turn++) {
      if (random() < 0.5) way.step();
      else {
        if (isDone) session.undo();
        else session.redo();
        isDone = !isDone;
      }
      expect(session.deck().slides, `seed ${seed}, turn ${turn}`).toEqual(isDone ? after : before);
    }
  }
});

test("all an agent did for a note is one step of undo, and what it does after that undo is a step again", () => {
  const { room, way, session } = slowSession();
  const before = session.deck().slides;
  session.open("s2");
  session.select(["s2b1"]);
  session.ask("Move these");
  way.drain();
  const note = room.take({ actor: "bot", name: "Bot", kind: "agent" })?.id ?? "";
  const change = (id: string, version: number) => {
    const { entry } = room.submit({
      id: `bot-${id}`,
      actor: "bot",
      base: version,
      ops: [move(id)],
      onStale: "refuse",
      note,
    });
    if (entry) way.tell({ type: "entry", entry });
    way.drain();
  };
  change("s2b1", 0);
  change("s2b2", 1);
  expect(session.undoesNote(note)).toBe(true);
  session.undo();
  way.drain();
  expect(session.deck().slides).toEqual(before);
  expect(session.canUndo()).toBe(false);

  change("s2b3", room.deck().version);
  expect(session.canUndo()).toBe(true);
  session.undo();
  way.drain();
  expect(session.deck().slides).toEqual(before);
});

/** A source of numbers from 0 to 1 that gives the same ones for the same seed. */
function dice(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function playHistory(seed: number) {
  const random = dice(seed);
  const { way, session } = slowSession();
  const history = [session.deck().slides];
  let at = 0;
  const turns: Record<string, (turn: number) => void> = {
    step: () => way.step(),
    commit(turn) {
      const id = random() < 0.5 ? "s1b1" : "s1b2";
      const isThere = session.deck().slides.s1?.blocks[id] !== undefined;
      const node = {
        order: "z",
        box: moved,
        content: { type: "shape", shape: "rect", fill: "#000" },
      };
      const change = { t: "set" as const, id, path: "box", value: { ...moved, x: turn } };
      const other = { t: "set" as const, id: "s1b3", path: "box", value: { ...moved, y: turn } };
      if (!isThere) session.commit([{ t: "add", parent: "s1", in: "blocks", id, node }, other]);
      else session.commit(random() < 0.4 ? [{ t: "del", id }, other] : [change]);
      history.length = at + 1;
      history.push(session.deck().slides);
      at++;
    },
    undo() {
      session.undo();
      at = Math.max(at - 1, 0);
    },
    redo() {
      session.redo();
      at = Math.min(at + 1, history.length - 1);
    },
  };
  for (let turn = 0; turn < 30; turn++) {
    const roll = random();
    const name = roll < 0.4 ? "step" : roll < 0.6 ? "commit" : roll < 0.85 ? "undo" : "redo";
    turns[name]?.(turn);
    expect(session.deck().slides, `seed ${seed}, turn ${turn}: ${name}`).toEqual(history[at]);
  }
  way.drain();
  expect(session.deck().slides, `seed ${seed}, at the end`).toEqual(history[at]);
}

test("commits, undo and redo follow a plain history however the room's answers fall between them", () => {
  for (let seed = 1; seed <= 400; seed++) playHistory(seed);
});
