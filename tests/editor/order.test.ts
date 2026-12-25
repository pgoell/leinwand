import { expect, test } from "vitest";
import { arrange, between, keysAfter } from "../../src/editor/commands/order.ts";

const pairs: [string | undefined, string | undefined][] = [
  [undefined, undefined],
  [undefined, "a0000"],
  ["a0009", undefined],
  ["a0000", "a0001"],
  ["a0001", "a0002"],
  ["a0009", "a0010"],
  ["a", "b"],
  ["a", "a1"],
  ["a", "a05"],
  ["az", "b"],
  ["azzz", "b1"],
  ["zzz", undefined],
  ["a-1", undefined],
  ["ü", undefined],
];

test.each(pairs)("a key between %s and %s", (before, after) => {
  const key = between(before, after);
  expect(key).toBeDefined();
  if (before !== undefined) expect((key ?? "") > before).toBe(true);
  if (after !== undefined) expect((key ?? "") < after).toBe(true);
});

test("no key where there is no room", () => {
  expect(between("a", "a")).toBeUndefined();
  expect(between("b", "a")).toBeUndefined();
  expect(between("a", "a0")).toBeUndefined();
  expect(between("a", "a00")).toBeUndefined();
  expect(between(undefined, "0")).toBeUndefined();
});

test("keys can go on being put in at any place, and stay short", () => {
  const keys = ["a0000", "a0001"];
  let seed = 7;
  for (let round = 0; round < 3000; round++) {
    seed = (seed * 48271) % 2147483647;
    const place = seed % (keys.length + 1);
    keys.splice(place, 0, between(keys[place - 1], keys[place]) ?? "none");
  }
  expect(keys).toEqual([...new Set(keys)].sort());
  expect(Math.max(...keys.map((key) => key.length))).toBeLessThan(16);
});

test("a hundred times to the back and to the front", () => {
  let first = "a0000";
  let last = "a0000";
  for (let round = 0; round < 100; round++) {
    const lower = between(undefined, first) ?? "none";
    const higher = between(last) ?? "";
    expect(lower < first && higher > last).toBe(true);
    first = lower;
    last = higher;
  }
  expect(last.length).toBeLessThanOrEqual(5);
});

test("only the moved blocks get new keys", () => {
  const keys = arrange(
    [
      { id: "b", order: "a0001" },
      { id: "x", order: "a0000" },
      { id: "y", order: "a0005" },
      { id: "c", order: "a0002" },
    ],
    new Set(["x", "y"]),
  );
  expect([...keys.keys()]).toEqual(["x", "y"]);
  const [x = "", y = ""] = keys.values();
  expect(["a0001", x, y, "a0002"]).toEqual(["a0001", x, y, "a0002"].sort());
  expect(x).not.toBe(y);
});

test("blocks that share a key all get new ones when one must go between them", () => {
  const same = ["a", "b", "c"].map((id) => ({ id, order: "a0" }));
  const keys = arrange(same, new Set(["b"]));
  expect([...keys.keys()]).toEqual(["a", "b", "c"]);
  expect([...keys.values()]).toEqual([...new Set(keys.values())].sort());
});

test("keys after the last one rise", () => {
  const keys = ["a0009", ...keysAfter("a0009", 70)];
  expect(keys).toEqual([...new Set(keys)].sort());
});
