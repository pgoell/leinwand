import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Page } from "playwright";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { Session } from "../../../src/session/index.ts";
import { app, freshDeck, openPointOf } from "../app.ts";

declare const leinwand: Session;

const { open, url } = app();
const deck = freshDeck();
const client = new Client({ name: "test", version: "1" });
let page: Page;

beforeAll(async () => {
  page = await open({ deck });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["src/agent/mcp.ts"],
      env: { PATH: process.env.PATH ?? "", LEINWAND_URL: url(), LEINWAND_DECK: deck },
    }),
  );
});
afterAll(() => client.close());

type Part = { type: string; text: string; data: string };
async function call(name: string, given: Record<string, unknown> = {}) {
  const { content, isError } = await client.callTool({ name, arguments: given });
  return { parts: content as Part[], text: (content as Part[]).at(-1)?.text, isError };
}
const words = (text: string) => ({
  base: 0,
  ops: [{ t: "set", id: "s2b1", path: "content/paras", value: [{ runs: [{ text }] }] }],
});
const title = () => page.locator('[data-block="s2b1"]').innerText();

test("an agent finds the tools, and what it changes is on the person's screen", async () => {
  const { tools } = await client.listTools();
  expect(tools.map(({ name }) => name)).toEqual([
    "read_deck",
    "read_slide",
    "change",
    "picture",
    "wait_for_note",
    "answer_note",
  ]);
  expect(await call("change", words("Three plans"))).toMatchObject({
    text: "Landed. The deck now has version 1.",
  });
  await expect.poll(title).toBe("Three plans");
});

test("a text that a person types in is refused in words, and lands once they are done", async () => {
  const { x, y } = await openPointOf(page, "s2b1");
  await page.mouse.dblclick(x, y);
  await page.keyboard.press("End");
  await page.waitForFunction(() => leinwand.editing()?.id === "s2b1");
  await expect
    .poll(async () => (await call("change", words("Mine"))).text)
    .toContain("locked: set s2b1 content/paras");
  expect((await call("change", words("Mine"))).isError).toBe(true);
  await page.keyboard.type("!");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => leinwand.waiting() === 0);
  expect(await title()).toBe("Three plans!");
  expect((await call("change", words("Mine"))).text).toContain("stale");
  expect((await call("change", { ...words("Mine"), base: 2 })).text).toContain("version 3");
  await expect.poll(title).toBe("Mine");
});

test("a picture comes as an image", async () => {
  const { parts } = await call("picture", { slide: "s2" });
  expect(parts[0]).toMatchObject({ type: "image", mimeType: "image/png" });
  expect(
    Buffer.from(parts[0]?.data ?? "", "base64")
      .subarray(1, 4)
      .toString(),
  ).toBe("PNG");
});

test("a call with the wrong arguments is an answer, not a crash", async () => {
  expect((await call("change", { ops: "x" })).isError).toBe(true);
  expect((await call("read_deck")).text).toContain("version 3");
});
