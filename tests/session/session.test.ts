import { expect, test } from "vitest";
import { sampleDeck } from "../../src/sample/index.ts";
import { blockIds, createSession, slideIds, slideOf } from "../../src/session/index.ts";

const moved = { x: 500, y: 500, w: 100, h: 100 };
const move = (id: string) => ({ t: "set" as const, id, path: "box", value: moved });

test("a commit shows at once and is one step of undo and redo", () => {
  const session = createSession(sampleDeck());
  const before = session.deck();
  expect(session.commit([move("s1b1"), move("s1b2")])).toEqual([]);
  expect(session.deck().slides.s1?.blocks.s1b1?.box).toEqual(moved);
  expect(session.deck().slides.s1?.blocks.s1b2?.box).toEqual(moved);

  session.undo();
  expect(session.deck().slides).toEqual(before.slides);
  expect([session.canUndo(), session.canRedo()]).toEqual([false, true]);

  session.redo();
  expect(session.deck().slides.s1?.blocks.s1b2?.box).toEqual(moved);
  expect([session.canUndo(), session.canRedo()]).toEqual([true, false]);
});

test("a commit that changes nothing is no step of undo", () => {
  const session = createSession(sampleDeck());
  const box = session.deck().slides.s1?.blocks.s1b1?.box;
  session.commit([{ t: "set", id: "s1b1", path: "box", value: box }]);
  expect(session.canUndo()).toBe(false);
});

test("a change that joins the step before it is undone and redone with it", () => {
  const session = createSession(sampleDeck());
  const before = session.deck();
  session.commit([move("s1b1")]);
  session.commit([move("s1b2")], { joins: true });
  session.undo();
  expect(session.deck().slides).toEqual(before.slides);
  expect(session.canUndo()).toBe(false);
  session.redo();
  expect(session.deck().slides.s1?.blocks.s1b1?.box).toEqual(moved);
  expect(session.deck().slides.s1?.blocks.s1b2?.box).toEqual(moved);
  session.undo();
  expect(session.deck().slides).toEqual(before.slides);
});

test("a change joins nothing when the commit before it changed nothing", () => {
  const session = createSession(sampleDeck());
  session.commit([move("s1b1")]);
  session.commit([move("s1b1")]);
  session.commit([move("s1b2")], { joins: true });
  session.undo();
  expect(session.deck().slides.s1?.blocks.s1b1?.box).toEqual(moved);
  expect(session.canUndo()).toBe(true);
});

test("a new change ends what could be done again", () => {
  const session = createSession(sampleDeck());
  session.commit([move("s1b1")]);
  session.undo();
  session.commit([move("s1b2")]);
  expect(session.canRedo()).toBe(false);
});

test("what a slide does not change stays the same object", () => {
  const session = createSession(sampleDeck());
  const before = session.deck();
  session.commit([move("s1b1")]);
  expect(session.deck().slides.s2).toBe(before.slides.s2);
  expect(session.deck().slides.s1?.blocks.s1b2).toBe(before.slides.s1?.blocks.s1b2);
});

test("undo of an added block drops it from the selection and ends its typing", () => {
  const session = createSession(sampleDeck());
  session.open("s1");
  const node = { order: "z", box: moved, content: { type: "text", paras: [] } };
  session.commit([{ t: "add", parent: "s1", in: "blocks", id: "new", node }]);
  session.edit("new");
  expect(session.selection()).toEqual(["new"]);
  session.undo();
  expect([session.selection(), session.editing()]).toEqual([[], null]);
});

test("selecting something else ends the typing, and leaving the slide ends both", () => {
  const session = createSession(sampleDeck());
  session.open("s2");
  session.edit("s2b1");
  session.select(["s2b1"]);
  expect(session.editing()?.id).toBe("s2b1");
  session.select(["s2b2"]);
  expect(session.editing()).toBe(null);
  session.open(null);
  expect(session.selection()).toEqual([]);
});

test("slides and blocks come in their order", () => {
  const deck = sampleDeck(12);
  expect(slideIds(deck).slice(0, 3)).toEqual(["s1", "s2", "s3"]);
  expect(slideIds(deck).at(-1)).toBe("s12");
  expect(blockIds(deck.slides.s1 ?? { order: "", layout: "", blocks: {}, builds: {} })[0]).toBe(
    "s1b1",
  );
  expect(slideOf(deck, "s3b2")).toBe("s3");
});
