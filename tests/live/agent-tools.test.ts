import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { afterAll, beforeAll, expect, test } from "vitest";
import { createServer, type Server } from "../../src/agent/server.ts";
import { TOOLS } from "../../src/agent/tools.ts";
import type { ClientMessage, ServerMessage } from "../../src/live/index.ts";
import { serve } from "../../src/server/index.ts";

let data: string;
let app: ReturnType<typeof serve>;
let url: string;
beforeAll(async () => {
  data = await mkdtemp(`${tmpdir()}/leinwand-`);
  app = serve({ port: 0, data });
  url = `http://localhost:${app.port}`;
});
afterAll(async () => {
  await app.stop();
  await rm(data, { recursive: true, force: true });
});

/** A person's window on a new deck, spoken for by hand, and an agent in the same deck. */
async function together() {
  const deck = `test-${crypto.randomUUID().slice(0, 8)}`;
  await fetch(`${url}/deck?deck=${deck}`);
  const socket = new WebSocket(`${url.replace("http", "ws")}/live?deck=${deck}`);
  const heard: ServerMessage[] = [];
  socket.onmessage = ({ data: text }) => heard.push(JSON.parse(text));
  await new Promise((resolve) => {
    socket.onopen = resolve;
  });
  const say = (message: ClientMessage) => socket.send(JSON.stringify(message));
  say({ type: "hello", who: { actor: "ann", name: "Ann", kind: "person" }, version: 0 });
  const agent = (name = "bot") => createServer({ url, deck, name, actor: name });
  return { deck, say, heard, agent };
}

function use(
  server: Server,
  name: string,
  input: Record<string, unknown> = {},
  signal?: AbortSignal,
) {
  const tool = TOOLS.find((each) => each.name === name);
  if (!tool) throw new Error(`No tool ${name}`);
  return tool.run(server, input, signal);
}
const set = (id: string, path: string, value: unknown) => ({ t: "set", id, path, value });

test("the outline shows the slides in order, and each block with its place and text", async () => {
  const { agent } = await together();
  const { text } = await use(agent(), "read_deck");
  expect(text).toContain("version 0");
  expect(text.indexOf("slide s1")).toBeLessThan(text.indexOf("slide s2"));
  expect(text).toContain(
    '  s2b1 [order a0000] at 120,90 size 1400x120: text 64px "Three things this season"',
  );
  expect(text).toContain("- A boat and a paddle");
});

test("a change lands, is read back, and shows as one agent to the person", async () => {
  const { agent, heard } = await together();
  const bot = agent();
  const ops = [set("s2b1", "content/size", 48)];
  expect((await use(bot, "change", { base: 0, ops })).text).toContain("version 1");
  expect((await use(bot, "change", { base: 0, ops })).text).toContain("already like that");
  const { version, slide } = JSON.parse((await use(bot, "read_slide", { slide: "s2" })).text);
  expect([version, slide.blocks.s2b1.content.size]).toEqual([1, 48]);
  await expect
    .poll(() => heard.findLast(({ type }) => type === "people"))
    .toMatchObject({
      people: [{ name: "Ann" }, { name: "bot", kind: "agent" }],
    });
});

test("a block that a person holds is refused with what to do, and nothing of the call lands", async () => {
  const { agent, say, heard } = await together();
  const bot = agent();
  say({ type: "hold", blocks: ["s2b1"] });
  await expect.poll(() => JSON.stringify(heard)).toContain('"holds":["s2b1"]');
  const ops = [set("s2b5", "content/size", 20), set("s2b1", "content/size", 20)];
  await expect(use(bot, "change", { base: 0, ops })).rejects.toThrow(
    /nothing was changed:\n- locked: set s2b1 content\/size: Ann is typing/,
  );
  expect((await use(bot, "read_deck")).text).toContain("version 0");
});

test("a change over one that the agent has not seen is refused as stale", async () => {
  const { agent } = await together();
  await use(agent("other"), "change", { base: 0, ops: [set("s2b1", "content/size", 50)] });
  const mine = { base: 0, ops: [set("s2b1", "content/size", 20)] };
  await expect(use(agent(), "change", mine)).rejects.toThrow("- stale: set s2b1 content/size");
});

test.each([
  ["a text for paragraphs", set("s2b1", "content/paras", "Hello"), "content/paras"],
  ["a shape turned into a text", set("s2b2", "content/type", "text"), "content/paras"],
  ["no paragraphs at all", { t: "set", id: "s2b1", path: "content/paras" }, "content/paras"],
  [
    "a block without a place",
    {
      t: "add",
      parent: "s2",
      in: "blocks",
      id: "new",
      node: { order: "b", content: { type: "shape", shape: "rect", fill: "red" } },
    },
    "box",
  ],
])("a block that no page could draw is refused: %s", async (_name, op, reason) => {
  const { agent } = await together();
  const bot = agent();
  await expect(use(bot, "change", { base: 0, ops: [op] })).rejects.toThrow(reason);
  expect((await use(bot, "read_deck")).text).toContain("version 0");
});

test("a new slide with a block on it lands", async () => {
  const { agent, deck } = await together();
  const block = {
    order: "a0",
    box: { x: 0, y: 0, w: 9, h: 9 },
    content: { type: "shape", shape: "rect", fill: "red" },
  };
  const node = { order: "a0000V", layout: "blank", blocks: { fresh: block }, builds: {} };
  const ops = [{ t: "add", parent: deck, in: "slides", id: "between", node }];
  await use(agent(), "change", { base: 0, ops });
  const { text } = await use(agent(), "read_deck");
  expect([...text.matchAll(/^slide (\S+)/gm)].map(([, id]) => id)).toEqual([
    "s1",
    "between",
    "s2",
    "s3",
  ]);
});

test("a note wakes the agent that waits, with the block it is about, and the answer comes back", async () => {
  const { agent, say, heard } = await together();
  const bot = agent();
  const waiting = use(bot, "wait_for_note");
  say({ type: "note", note: { id: "n1", text: "Shorter", slide: "s2", blocks: ["s2b1"] } });
  const note = JSON.parse((await waiting).text);
  expect(note).toMatchObject({ id: "n1", text: "Shorter", slide: "s2", version: 0 });
  expect(note.blocks[0].id).toBe("s2b1");
  await use(bot, "answer_note", { note: "n1", text: "Done" });
  await expect
    .poll(() => heard.findLast(({ type }) => type === "notes"))
    .toMatchObject({
      notes: [{ id: "n1", state: "answered", answer: "Done" }],
    });
});

test("a wait outlasts the server's patience with silent requests", async () => {
  const { agent, say } = await together();
  const waiting = use(agent(), "wait_for_note");
  setTimeout(() => {
    say({ type: "note", note: { id: "late", text: "Still there?", slide: "s2", blocks: [] } });
  }, 13_000);
  expect((await waiting).text).toContain("Still there?");
});

test("an agent that hung up while it waited takes no note away from the next one", async () => {
  const { agent, say } = await together();
  const quitter = new AbortController();
  const given = use(agent("gone"), "wait_for_note", {}, quitter.signal).catch(() => "hung up");
  await expect.poll(async () => (await fetch(`${url}/deck`)).ok).toBe(true);
  quitter.abort();
  expect(await given).toBe("hung up");
  await fetch(`${url}/deck`);
  say({ type: "note", note: { id: "n1", text: "Anyone?", slide: "s2", blocks: [] } });
  expect((await use(agent(), "wait_for_note")).text).toContain("Anyone?");
});

test("trouble reads as advice", async () => {
  const nobody = createServer({ url: "http://localhost:1", deck: "x", name: "a", actor: "a" });
  await expect(use(nobody, "read_deck")).rejects.toThrow("does not answer at http://localhost:1");
  const noDeck = createServer({ url, deck: "never-opened", name: "a", actor: "a" });
  await expect(use(noDeck, "read_deck")).rejects.toThrow(`opens ${url}/?deck=never-opened`);
});

test("the command line does the same, and two calls are one writer", async () => {
  const { deck } = await together();
  const run = async (...args: string[]) => {
    const child = Bun.spawn([process.execPath, "src/agent/cli.ts", ...args], {
      env: { ...process.env, LEINWAND_URL: url, LEINWAND_DECK: deck },
      stderr: "pipe",
    });
    const [out, error] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    return { out, error, code: await child.exited };
  };
  const change = (size: unknown) =>
    run("change", "--base", "0", "--ops", JSON.stringify([set("s2b1", "content/size", size)]));
  expect(await change(40)).toMatchObject({ code: 0, out: expect.stringContaining("version 1") });
  expect(await change(44)).toMatchObject({ code: 0, out: expect.stringContaining("version 2") });
  expect(await change("big")).toMatchObject({ code: 1, error: expect.stringContaining("invalid") });
  expect(await run("change", "--base", "0", "--ops", "[")).toMatchObject({
    code: 1,
    error: expect.stringContaining("--ops is not JSON"),
  });
  const { out } = await run("--help");
  for (const { name } of TOOLS) expect(out).toContain(name);
});
