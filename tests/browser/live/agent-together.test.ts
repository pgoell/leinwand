import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, expect, test } from "vitest";
import type { Para, Session } from "../../../src/session/index.ts";
import { app, boxOf, freshDeck, openPointOf } from "../app.ts";

declare const leinwand: Session;

const { open, agent, url } = app();
const client = new Client({ name: "test", version: "1" });
afterAll(() => client.close());

type Blocks = Record<string, { box: unknown; content: { color?: string; paras?: Para[] } }>;
const textOf = (blocks: Blocks, id: string) =>
  blocks[id]?.content.paras?.map((para) => para.runs.map((run) => run.text).join("")).join("\n");

test("a person drags one block and types in another while a script changes a third through MCP, and all three are there after a reload on both sides", async () => {
  const deck = freshDeck();
  const page = await open({ deck });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ["src/agent/mcp.ts"],
      env: { PATH: process.env.PATH ?? "", LEINWAND_URL: url(), LEINWAND_DECK: deck },
    }),
  );
  const recolour = async (id: string, value: string, base: number) => {
    const ops = [{ t: "set", id, path: "content/color", value }];
    const { content } = await client.callTool({ name: "change", arguments: { base, ops } });
    return (content as { text: string }[]).at(-1)?.text;
  };

  const text = await openPointOf(page, "s2b6");
  await page.mouse.dblclick(text.x, text.y);
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Typed while it happened.");
  expect(await recolour("s2b9", "#e4572e", 0)).toBe("Landed. The deck now has version 1.");
  expect(textOf((await agent(deck, "deck")).slides.s2.blocks, "s2b6")).not.toContain("Typed");

  const card = await openPointOf(page, "s2b4");
  await page.mouse.move(card.x, card.y);
  await page.mouse.down();
  await page.mouse.move(card.x + 30, card.y + 60, { steps: 5 });
  expect(await page.evaluate(() => Object.keys(leinwand.preview))).toEqual(["s2b4"]);
  const midDrag = await recolour("s2b10", "#1f5673", 1);
  expect(midDrag).toMatch(/^Landed\. The deck now has version \d\.$/);
  expect((await agent(deck, "deck")).slides.s2.blocks.s2b4.box).toEqual({
    x: 1280,
    y: 300,
    w: 520,
    h: 560,
  });
  await page.mouse.up();
  await page.waitForFunction(() => leinwand.waiting() === 0);
  const dropped = await boxOf(page, "s2b4");
  expect(dropped.x).toBeGreaterThan(1300);

  const check = async () => {
    const blocks: Blocks = (await agent(deck, "deck")).slides.s2.blocks;
    expect(textOf(blocks, "s2b6")).toContain("Typed while it happened.");
    expect(blocks.s2b9?.content.color).toBe("#e4572e");
    expect(blocks.s2b10?.content.color).toBe("#1f5673");
    expect(blocks.s2b4?.box).toEqual(dropped);
    expect(await page.evaluate(() => leinwand.deck().slides.s2?.blocks)).toEqual(blocks);
  };
  await check();
  await page.reload();
  await page.waitForSelector('[data-block="s2b4"]');
  await check();
  expect(await page.evaluate(() => leinwand.notices())).toEqual([]);
  await page.close();
});
