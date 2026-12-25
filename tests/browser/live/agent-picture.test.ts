import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import { shoot as shootDirectly } from "../../../src/server/camera.ts";
import { app, freshDeck } from "../app.ts";

const { open, agent, url } = app();
let reader: Page;
beforeAll(async () => {
  reader = await open();
});
afterAll(() => reader?.close());

const shoot = (deck: string, slide: string, version: number) =>
  fetch(url(`agent/png?deck=${deck}&slide=${slide}&version=${version}`));

/** The size of a PNG and its colours at some points. */
async function look(png: Response, points: [number, number][]) {
  const base64 = Buffer.from(await png.arrayBuffer()).toString("base64");
  return reader.evaluate(
    async ({ bytes, at }) => {
      const blob = new Blob([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))]);
      const bitmap = await createImageBitmap(blob);
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      context?.drawImage(bitmap, 0, 0);
      const colours = at.map(([x, y]) =>
        [...(context?.getImageData(x, y, 1, 1).data ?? [])].slice(0, 3).join(),
      );
      return { size: [bitmap.width, bitmap.height], colours };
    },
    { bytes: base64, at: points },
  );
}

const paint = (id: string, fill: string) => [{ t: "set", id, path: "content/fill", value: fill }];

test("a picture asked for right after a change shows that change, every time", async () => {
  const deck = freshDeck();
  await fetch(url(`deck?deck=${deck}`));
  for (let round = 1; round <= 12; round++) {
    const colour = [round * 20, 255 - round * 20, 90];
    const { version } = await agent(deck, "change", {
      base: round - 1,
      ops: paint("s2b2", `rgb(${colour})`),
    });
    expect(version).toBe(round);
    const seen = await look(await shoot(deck, "s2", version), [[140, 840]]);
    expect(seen).toEqual({ size: [1920, 1080], colours: [colour.join()] });
  }
});

test("a picture waits until the page has the version asked for", async () => {
  const [deck, other] = [freshDeck(), freshDeck()];
  for (const id of [deck, other]) await fetch(url(`deck?deck=${id}`));
  const origin = new URL(url()).origin;
  await shootDirectly(origin, deck, "s2", 0);
  const early = shootDirectly(origin, deck, "s2", 1);
  const first = await Promise.race([
    early.then(() => "too early"),
    shootDirectly(origin, other, "s2", 0).then(() => "still waiting"),
  ]);
  expect(first).toBe("still waiting");
  await agent(deck, "change", { base: 0, ops: paint("s2b2", "rgb(9,8,7)") });
  expect((await look(new Response(await early), [[140, 840]])).colours).toEqual(["9,8,7"]);
});

test("pictures of two slides asked for at once each show their own, from edge to edge", async () => {
  const deck = freshDeck();
  await fetch(url(`deck?deck=${deck}`));
  const [first, second] = await Promise.all([shoot(deck, "s1", 0), shoot(deck, "s2", 0)]);
  const corners: [number, number][] = [
    [0, 0],
    [639, 1079],
    [1919, 1079],
  ];
  expect((await look(first, corners)).colours).toEqual(["31,86,115", "31,86,115", "255,255,255"]);
  expect((await look(second, corners)).colours).toEqual(Array(3).fill("255,255,255"));
});

test("a slide that an agent just added can be seen, and the camera counts as nobody", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  await shoot(deck, "s1", 0);
  const node = {
    order: "b",
    layout: "blank",
    blocks: {
      full: {
        order: "a",
        box: { x: 0, y: 0, w: 1920, h: 1080 },
        content: { type: "shape", shape: "rect", fill: "rgb(1,2,3)" },
      },
    },
    builds: {},
  };
  const ops = [{ t: "add", parent: deck, in: "slides", id: "new", node }];
  await agent(deck, "change", { base: 0, ops });
  expect((await look(await shoot(deck, "new", 1), [[1919, 0]])).colours).toEqual(["1,2,3"]);
  const people = await page.evaluate(() =>
    (window as unknown as { leinwand: { people(): { name: string }[] } }).leinwand
      .people()
      .map(({ name }) => name),
  );
  expect(people).toEqual(["Test agent"]);
  await page.close();
});

test("a slide or a version that is not there is refused at once", async () => {
  const deck = freshDeck();
  await fetch(url(`deck?deck=${deck}`));
  expect((await shoot(deck, "nope", 0)).status).toBe(404);
  expect((await shoot(deck, "s1", 7)).status).toBe(400);
});
