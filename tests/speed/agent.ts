/**
 * Measures how long an agent's change takes to show in a browser: from just
 * before the call to the MCP server's `change` tool until the page has painted
 * the change, both read from this machine's clock. Prints the numbers and
 * exits with 1 if the target of docs/plan.md is missed.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { chromium } from "playwright";
import { serve } from "../../src/server/index.ts";

const CHANGES = 30;
const TARGET_MS = 100;

const data = await mkdtemp(`${tmpdir()}/leinwand-speed-`);
const server = serve({ port: 0, data });
const url = `http://localhost:${server.port}`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.goto(url);
await page.click('[data-slide="s2"]');
await page.waitForSelector('[data-slide="s2"].open');
await page.waitForFunction(() => !document.querySelector(".world.flying"));
await page.evaluate(() => {
  const paintedAt: Record<string, number> = {};
  Object.assign(window, { paintedAt });
  const title = document.querySelector('[data-block="s2b1"]') as HTMLElement;
  new MutationObserver(() => {
    const text = title.textContent ?? "";
    requestAnimationFrame(() => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        paintedAt[text] ??= Date.now();
      };
      port2.postMessage(null);
    });
  }).observe(title, { childList: true, characterData: true, subtree: true });
});

const client = new Client({ name: "speed", version: "1" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [new URL("../../src/agent/mcp.ts", import.meta.url).pathname],
    env: { PATH: process.env.PATH ?? "", LEINWAND_URL: url },
  }),
);

const times: number[] = [];
for (let change = 1; change <= CHANGES; change++) {
  const text = `Change number ${change}`;
  const ops = [{ t: "set", id: "s2b1", path: "content/paras", value: [{ runs: [{ text }] }] }];
  const before = Date.now();
  await client.callTool({ name: "change", arguments: { base: 0, ops } });
  const painted = await page.waitForFunction(
    (wanted) => (window as unknown as { paintedAt: Record<string, number> }).paintedAt[wanted],
    text,
  );
  times.push(Number(await painted.jsonValue()) - before);
}

const sorted = times.toSorted((a, b) => a - b);
const median = sorted[Math.floor(CHANGES / 2)] ?? Number.NaN;
console.log(
  `an agent's change on screen: median ${median} ms, worst ${sorted.at(-1)} ms of ${CHANGES} (target: median under ${TARGET_MS} ms)`,
);

await client.close();
await browser.close();
await server.stop();
await rm(data, { recursive: true, force: true });
process.exit(median < TARGET_MS ? 0 : 1);
