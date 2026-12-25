/**
 * Drives a running leinwand the way a person does and says what it saw: select,
 * move, type, undo, on a deck of its own. Screenshots go to `.verify/`. Exits with 1 if a flow fails.
 *
 * Usage: bun tests/verify/drive.ts http://localhost:4649/
 */
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright";

const url = process.argv[2];
if (!url) throw new Error("Give the address of a running leinwand");
const OUT = ".verify";
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));

type Box = { x: number; y: number; w: number; h: number };
const boxOf = (id: string): Promise<Box> =>
  page.evaluate(
    (block) =>
      (
        window as unknown as {
          leinwand: {
            deck(): { slides: Record<string, { blocks: Record<string, { box: Box }> }> };
          };
        }
      ).leinwand.deck().slides.s2?.blocks[block]?.box as Box,
    id,
  );
const textOf = (id: string) => page.locator(`[data-block="${id}"]`).innerText();
const selected = () =>
  page
    .locator("[data-selected]")
    .evaluateAll((all) => all.map((each) => each.getAttribute("data-selected")));
async function middleOf(id: string) {
  const rect = await page.locator(`[data-block="${id}"]`).boundingBox();
  if (!rect) throw new Error(`No block ${id}`);
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

let failed = false;
async function flow(name: string, run: (page: Page) => Promise<string | true>) {
  const result = await run(page).catch((error: Error) => error.message);
  const file = `${OUT}/${name.replaceAll(" ", "-")}.png`;
  await page.screenshot({ path: file });
  if (result !== true) failed = true;
  console.log(
    `${result === true ? "ok  " : "FAIL"} ${name}${result === true ? "" : `: ${result}`} (${file})`,
  );
}

await page.goto(`${url}?deck=verify-${Date.now()}`);
await page.waitForSelector(".slide");

await flow("open a slide", async () => {
  await page.click('[data-slide="s2"]');
  await page.waitForSelector('[data-slide="s2"].open');
  await page.waitForFunction(() => !document.querySelector(".world.flying"));
  return true;
});

await flow("select", async () => {
  const { x, y } = await middleOf("s2b1");
  await page.mouse.click(x, y);
  const now = await selected();
  return now.join() === "s2b1" || `selected ${now.join() || "nothing"}`;
});

const before = await boxOf("s2b1");
await flow("move", async () => {
  const { x, y } = await middleOf("s2b1");
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.keyboard.down("Alt");
  await page.mouse.move(x + 90, y + 45, { steps: 12 });
  await page.keyboard.up("Alt");
  await page.mouse.up();
  const after = await boxOf("s2b1");
  return (after.x > before.x && after.y > before.y) || `the box is still ${JSON.stringify(after)}`;
});

await flow("undo the move", async () => {
  await page.keyboard.press("Control+z");
  const after = await boxOf("s2b1");
  return JSON.stringify(after) === JSON.stringify(before) || `the box is ${JSON.stringify(after)}`;
});

await flow("type", async () => {
  const { x, y } = await middleOf("s2b1");
  await page.mouse.dblclick(x, y);
  await page.keyboard.press("Control+End");
  await page.keyboard.type(", typed by verify");
  await page.keyboard.press("Escape");
  const text = await textOf("s2b1");
  return text.endsWith(", typed by verify") || `the text is ${JSON.stringify(text)}`;
});

await flow("undo the typing", async () => {
  await page.keyboard.press("Control+z");
  const text = await textOf("s2b1");
  return text === "Three things this season" || `the text is ${JSON.stringify(text)}`;
});

if (errors.length > 0) {
  failed = true;
  console.log(`FAIL errors in the page: ${errors.join("; ")}`);
}
await browser.close();
process.exit(failed ? 1 : 0);
