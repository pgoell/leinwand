import type { Page } from "playwright";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Caret, Content, Para, Session } from "../../src/session/index.ts";
import { app, boxOf, MOD } from "./app.ts";

declare const leinwand: Session;

const { open } = app();
let page: Page;
beforeEach(async () => {
  page = await open();
});
afterEach(() => page.close());

const TITLE = "s2b1";
const BODY = "s2b6";

const startTyping = (id: string, caret: Caret = "end") =>
  page.evaluate(([block, where]) => leinwand.edit(block, where), [id, caret] as [string, Caret]);
const undo = () => page.evaluate(() => leinwand.undo());

const blockNow = (id: string) =>
  page.evaluate((block) => leinwand.deck().slides.s2?.blocks[block], id);
const parasOf = async (id: string) =>
  ((await blockNow(id))?.content as { paras: Para[] } | undefined)?.paras;
const version = () => page.evaluate(() => leinwand.deck().version);
const editing = () => page.evaluate(() => leinwand.editing()?.id ?? null);
const landed = (from: number) =>
  page.waitForFunction((before) => leinwand.deck().version > before, from);
const onScreen = (id: string) => page.locator(`[data-block="${id}"] .text`).innerText();

const setContent = (id: string, change: Partial<Extract<Content, { type: "text" }>>) =>
  page.evaluate(
    ([block, more]) => {
      const { content } = leinwand.deck().slides.s2?.blocks[block] ?? {};
      leinwand.commit([{ t: "set", id: block, path: "content", value: { ...content, ...more } }]);
    },
    [id, change] as const,
  );

const plain = (...lines: string[]): Para[] =>
  lines.map((text) => ({ runs: text === "" ? [] : [{ text }] }));
const bullets = (...lines: string[]): Para[] =>
  plain(...lines).map((para) => ({ ...para, list: "bullet" }));

const VARIED: Para[] = [
  { runs: [{ text: "Office " }, { text: "waffles ", bold: true }, { text: "at  noon  " }] },
  { runs: [] },
  { runs: [{ text: "A long line that has to wrap, and then" }], list: "bullet" },
  { runs: [{ text: "one\ntwo\n", italic: true }], list: "bullet" },
  { runs: [], list: "number" },
  { runs: [{ text: "ten" }], list: "number" },
];

/** Where a character of a text is on the screen: its left edge and the middle of its height. */
const pointAt = (id: string, line: number, offset: number) =>
  page
    .locator(`[data-block="${id}"] :is(p, li)`)
    .nth(line)
    .evaluate((element, at) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let left = at;
      let node = walker.nextNode() as globalThis.Text;
      while (left > node.length) {
        left -= node.length;
        node = walker.nextNode() as globalThis.Text;
      }
      const range = document.createRange();
      range.setStart(node, left);
      range.setEnd(node, Math.min(left + 1, node.length));
      const rect = range.getClientRects()[0] as DOMRect;
      return { x: rect.left, y: rect.top + rect.height / 2 };
    }, offset);

for (const align of ["left", "center", "right"] as const) {
  test(`nothing moves when typing starts and ends, aligned ${align}`, async () => {
    await setContent(BODY, { paras: VARIED, align });
    const before = await page.screenshot();
    await startTyping(BODY);
    expect((await page.screenshot()).equals(before)).toBe(true);
    await page.keyboard.press("Escape");
    expect(await editing()).toBe(null);
    expect((await page.screenshot()).equals(before)).toBe(true);
  });
}

test("what is typed looks the same once the typing has ended", async () => {
  await startTyping(BODY);
  await page.keyboard.type(" fi ffl  \n- x");
  await page.keyboard.press("Shift+Enter");
  const before = await page.screenshot();
  await page.keyboard.press("Escape");
  expect((await page.screenshot()).equals(before)).toBe(true);
});

test("a stretch of typing lands after a pause, as one step of undo", async () => {
  const start = await version();
  await startTyping(TITLE);
  await page.keyboard.type(", and more");
  expect(await version()).toBe(start);
  await landed(start);
  expect(await version()).toBe(start + 1);
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season, and more"));
  expect(await editing()).toBe(TITLE);
  await undo();
  expect(await onScreen(TITLE)).toBe("Three things this season");
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season"));
});

test("undo and redo while typing, with the caret where the change was", async () => {
  await startTyping(TITLE, await pointAt(TITLE, 0, 6));
  await page.keyboard.type("good ");
  await page.keyboard.press(`${MOD}+z`);
  expect(await onScreen(TITLE)).toBe("Three things this season");
  await page.keyboard.press(`${MOD}+Shift+z`);
  expect(await onScreen(TITLE)).toBe("Three good things this season");
  await page.keyboard.type("new ");
  await page.keyboard.press("Escape");
  expect(await parasOf(TITLE)).toEqual(plain("Three good new things this season"));
});

test("Escape keeps what was typed, and the block stays selected", async () => {
  await startTyping(TITLE);
  await page.keyboard.type("!");
  await page.keyboard.press("Escape");
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season!"));
  expect(await page.evaluate(() => leinwand.selection())).toEqual([TITLE]);
  await undo();
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season"));
});

test("selecting something else, or leaving the slide, keeps what was typed", async () => {
  await startTyping(TITLE);
  await page.keyboard.type("1");
  await page.evaluate(() => leinwand.select(["s2b2"]));
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season1"));
  await startTyping(TITLE);
  await page.keyboard.type("2");
  await startTyping(BODY);
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season12"));
  await page.keyboard.type(" Yes.");
  await page.evaluate(() => leinwand.open(null));
  expect(await parasOf(BODY)).toEqual(
    plain("Six sea kayaks replace the oldest of the fleet. Yes."),
  );
  expect(await onScreen(BODY)).toContain("Yes.");
});

test("a click beside the slide ends the typing and keeps it", async () => {
  await startTyping(TITLE);
  await page.keyboard.type("!");
  await page.mouse.click(20, 500);
  expect(await editing()).toBe(null);
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season!"));
});

test("a text that was emptied goes away, and one undo brings all of it back", async () => {
  const start = await version();
  await startTyping(TITLE, "all");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  expect(await blockNow(TITLE)).toBeUndefined();
  expect(await page.evaluate(() => leinwand.selection())).toEqual([]);
  expect(await page.locator(`[data-block="${TITLE}"]`).count()).toBe(0);
  expect(await version()).toBe(start + 1);
  await undo();
  expect(await onScreen(TITLE)).toBe("Three things this season");
});

test("an emptied text goes away also when something else is selected", async () => {
  await startTyping(TITLE, "all");
  await page.keyboard.press("Delete");
  await page.evaluate(() => leinwand.select(["s2b2"]));
  expect(await blockNow(TITLE)).toBeUndefined();
  expect(await page.evaluate(() => leinwand.selection())).toEqual(["s2b2"]);
  await undo();
  expect(await onScreen(TITLE)).toBe("Three things this season");
});

test("the key that starts the typing lands in the text, also in a new block", async () => {
  await page.evaluate(() => {
    const start = (event: KeyboardEvent) => {
      if (leinwand.editing() || event.key.length > 1) return;
      const content = {
        type: "text",
        paras: [{ runs: [] }],
        size: 40,
        color: "#000",
        align: "left",
      };
      const box = { x: 100, y: 900, w: 600, h: 70 };
      const node = { order: "b", box, content };
      if (event.key === "n")
        leinwand.commit([{ t: "add", parent: "s2", in: "blocks", id: "fresh", node }]);
      leinwand.edit(event.key === "n" ? "fresh" : "s2b1", "end");
    };
    window.addEventListener("keydown", start);
  });
  await page.keyboard.type("xyz");
  expect(await onScreen(TITLE)).toBe("Three things this seasonxyz");
  await page.keyboard.press("Escape");
  await page.keyboard.type("new");
  expect(await onScreen("fresh")).toBe("new");
  await page.keyboard.press("Escape");
  expect(await parasOf("fresh")).toEqual(plain("new"));
});

test("the caret opens where the person pointed, or around everything", async () => {
  for (const [line, offset] of [
    [0, 0],
    [0, 12],
    [0, 30],
  ] as const) {
    await startTyping(BODY, await pointAt(BODY, line, offset));
    await page.keyboard.type("|");
    expect((await onScreen(BODY)).indexOf("|")).toBe(offset);
    await page.keyboard.press("Backspace");
  }
  await startTyping(BODY, "all");
  await page.keyboard.type("Gone");
  expect(await onScreen(BODY)).toBe("Gone");
});

test("the caret opens at the point also when something lies over the slide", async () => {
  const point = await pointAt(BODY, 0, 12);
  await page.evaluate(() => {
    const cover = document.createElement("div");
    cover.style.cssText = "position:fixed;inset:0;z-index:9";
    document.body.append(cover);
  });
  await startTyping(BODY, point);
  await page.keyboard.type("|");
  expect((await onScreen(BODY)).indexOf("|")).toBe(12);
});

test("a point below the text opens it at its last line", async () => {
  const last = await pointAt(BODY, 0, 46);
  await startTyping(BODY, { x: last.x + 40, y: last.y + 90 });
  await page.keyboard.type("|");
  expect(await onScreen(BODY)).toMatch(/fleet\.\|$/);
});

test("the mouse puts the caret and marks a stretch", async () => {
  await startTyping(BODY);
  const from = await pointAt(BODY, 0, 4);
  const to = await pointAt(BODY, 0, 14);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("sea kayaks");
  await page.keyboard.type("boats");
  expect(await onScreen(BODY)).toBe("Six boats replace the oldest of the fleet.");
  const spot = await pointAt(BODY, 0, 3);
  await page.mouse.click(spot.x, spot.y);
  await page.keyboard.type("ty");
  expect(await onScreen(BODY)).toBe("Sixty boats replace the oldest of the fleet.");
  await page.mouse.dblclick(spot.x + 30, spot.y);
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("boats");
});

test("bold and italic from the keyboard, each a step of its own", async () => {
  await startTyping(TITLE);
  await page.keyboard.type(" is ");
  await page.keyboard.press(`${MOD}+b`);
  await page.keyboard.type("on");
  await page.keyboard.press(`${MOD}+b`);
  await page.keyboard.type("!");
  await page.keyboard.press("Escape");
  expect((await parasOf(TITLE))?.[0]?.runs).toEqual([
    { text: "Three things this season is " },
    { text: "on", bold: true },
    { text: "!" },
  ]);
  await startTyping(TITLE, "all");
  await page.keyboard.press(`${MOD}+i`);
  expect((await parasOf(TITLE))?.[0]?.runs.every(({ italic }) => italic)).toBe(true);
  await page.keyboard.press(`${MOD}+z`);
  expect((await parasOf(TITLE))?.[0]?.runs.some(({ italic }) => italic)).toBe(false);
});

test("Enter keeps bold going into the next paragraph", async () => {
  await startTyping(TITLE);
  await page.keyboard.press(`${MOD}+b`);
  await page.keyboard.press("Enter");
  await page.keyboard.type("x");
  await page.keyboard.press("Escape");
  expect((await parasOf(TITLE))?.[1]?.runs).toEqual([{ text: "x", bold: true }]);
});

test("Enter in a list goes on with it, and on an empty item leaves it", async () => {
  await setContent(BODY, { paras: bullets("a", "c") });
  await startTyping(BODY, "all");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("End");
  await page.keyboard.type("\nb\n");
  expect(await page.locator(`[data-block="${BODY}"] li`).count()).toBe(4);
  await page.keyboard.type("\nout");
  await page.keyboard.press("Escape");
  expect(await parasOf(BODY)).toEqual([...bullets("a", "b"), ...plain("out"), ...bullets("c")]);
  await undo();
  expect(await parasOf(BODY)).toEqual(bullets("a", "c"));
});

test("Backspace at the start of an item leaves the list, and then joins the lines", async () => {
  await setContent(BODY, { paras: bullets("a", "b", "c") });
  await startTyping(BODY, await pointAt(BODY, 1, 0));
  await page.keyboard.press("Backspace");
  expect(await page.locator(`[data-block="${BODY}"] ul`).count()).toBe(2);
  await page.keyboard.press("Backspace");
  await page.keyboard.type("-");
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await page.keyboard.press("Escape");
  expect(await parasOf(BODY)).toEqual(bullets("a-bc"));
});

test("Shift+Enter breaks the line inside the paragraph, and typing goes on there", async () => {
  await startTyping(TITLE, "all");
  await page.keyboard.type("one");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("two");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("x");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("three");
  await page.keyboard.press("Escape");
  expect(await parasOf(TITLE)).toEqual(plain("one\ntwo\nthree"));
});

test("typing and cutting over paragraphs of different kinds leaves one", async () => {
  await setContent(BODY, { paras: [...plain("ab"), ...bullets("cd", "ef")] });
  await startTyping(BODY, await pointAt(BODY, 0, 1));
  const to = await pointAt(BODY, 1, 1);
  await page.keyboard.down("Shift");
  await page.mouse.click(to.x, to.y);
  await page.keyboard.up("Shift");
  await page.keyboard.type("X");
  await page.keyboard.press(`${MOD}+z`);
  await page.keyboard.press(`${MOD}+Shift+z`);
  expect(await parasOf(BODY)).toEqual([...plain("aXd"), ...bullets("ef")]);
});

test("cut and paste keep the marks and the lists", async () => {
  const paras: Para[] = [
    ...plain("ab"),
    { runs: [{ text: "c  d\ne", bold: true }], list: "bullet" },
    { runs: [{ text: "f" }], list: "number" },
  ];
  await setContent(BODY, { paras });
  await startTyping(BODY, "all");
  await page.keyboard.press(`${MOD}+x`);
  expect((await onScreen(BODY)).trim()).toBe("");
  const before = await version();
  await page.keyboard.press(`${MOD}+v`);
  expect(await version()).toBe(before);
  await page.keyboard.press("Escape");
  expect(await parasOf(BODY)).toEqual(paras);
});

const paste = (data: Record<string, string>) =>
  page.evaluate((entries) => {
    const clipboardData = new DataTransfer();
    for (const [type, value] of Object.entries(entries)) clipboardData.setData(type, value);
    const event = new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true });
    document.activeElement?.dispatchEvent(event);
  }, data);

test("a paste from another program brings its text, bold, italic and lists, and nothing else", async () => {
  await startTyping(TITLE, "all");
  await paste({
    "text/html": `<html><head><style>p{color:red}</style></head><body>
      <!--StartFragment--><b style="font-weight:normal"><h1>Plan
      of   the day</h1><p>Start <span style="font-weight:700">early</span> <em>please</em></p><br>
      <ul><li><p>one</p><ul><li>deeper</li></ul></li></ul><ol><li>first</li></ol>
      <script>window.stolen = 1</script><img src=x onerror="window.stolen = 1"></b><!--EndFragment--></body></html>`,
    "text/plain": "not this",
  });
  await page.keyboard.press("Escape");
  expect(await parasOf(TITLE)).toEqual([
    ...plain("Plan of the day"),
    {
      runs: [
        { text: "Start " },
        { text: "early", bold: true },
        { text: " " },
        { text: "please", italic: true },
      ],
    },
    ...plain(""),
    ...bullets("one", "deeper"),
    { runs: [{ text: "first" }], list: "number" },
  ]);
  expect(await page.evaluate(() => "stolen" in window)).toBe(false);
});

test("a paste of lines into a list gives items, and is a step of its own", async () => {
  await setContent(BODY, { paras: bullets("ad") });
  await startTyping(BODY, await pointAt(BODY, 0, 1));
  await page.keyboard.type("b");
  await paste({ "text/plain": "x\r\ny" });
  expect(await parasOf(BODY)).toEqual(bullets("abx", "yd"));
  await page.keyboard.press(`${MOD}+z`);
  expect(await parasOf(BODY)).toEqual(bullets("abd"));
});

test("the box grows with its text, in the same step, and never shrinks", async () => {
  const start = await boxOf(page, TITLE);
  await startTyping(TITLE);
  await page.keyboard.type("\nand\nmore");
  const grown = await boxOf(page, TITLE);
  expect(grown.h).toBeGreaterThan(start.h);
  await page.keyboard.press("Escape");
  expect((await blockNow(TITLE))?.box).toEqual(grown);
  await startTyping(TITLE);
  for (const _ of "\nmore") await page.keyboard.press("Backspace");
  await page.keyboard.press("Escape");
  expect((await blockNow(TITLE))?.box).toEqual(grown);
  await undo();
  await undo();
  expect(await boxOf(page, TITLE)).toEqual(start);
  expect(await onScreen(TITLE)).toBe("Three things this season");
});

test("a box that grew while typing goes back when the text does", async () => {
  const start = await boxOf(page, TITLE);
  await startTyping(TITLE);
  await page.keyboard.type("\nab");
  expect((await boxOf(page, TITLE)).h).toBeGreaterThan(start.h);
  for (const _ of "\nab") await page.keyboard.press("Backspace");
  expect(await boxOf(page, TITLE)).toEqual(start);
});

test("the slide does not scroll when the caret goes past its edge", async () => {
  await startTyping(BODY);
  const before = await page.locator(".slide.open").boundingBox();
  await page.keyboard.type("\n".repeat(30));
  await page.keyboard.type("down here");
  const scrolled = await page.evaluate(() =>
    [...document.querySelectorAll("*")].some(
      ({ scrollTop, scrollLeft }) => scrollTop || scrollLeft,
    ),
  );
  expect(scrolled).toBe(false);
  expect(await page.locator(".slide.open").boundingBox()).toEqual(before);
});

test("a change of the look while typing leaves what was typed alone", async () => {
  await startTyping(TITLE);
  await page.keyboard.type("!");
  await page.evaluate(() =>
    leinwand.commit([{ t: "set", id: "s2b1", path: "content/align", value: "center" }]),
  );
  await page.keyboard.type("?");
  await page.keyboard.press("Escape");
  expect((await blockNow(TITLE))?.content).toMatchObject({
    align: "center",
    paras: plain("Three things this season!?"),
  });
});

test("keys, the clipboard and presses in the text stay there", async () => {
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    for (const name of ["keydown", "keyup", "copy", "cut", "paste", "pointerdown", "dblclick"])
      window.addEventListener(name, (event) => seen.push(event.type));
  });
  await startTyping(TITLE);
  for (const key of [
    "Delete",
    "ArrowLeft",
    "Tab",
    "a",
    ...["a", "c", "x", "v", "d"].map((k) => `${MOD}+${k}`),
  ])
    await page.keyboard.press(key);
  const middle = await pointAt(TITLE, 0, 5);
  await page.mouse.dblclick(middle.x, middle.y);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  expect(await editing()).toBe(TITLE);
  await page.keyboard.type("Four");
  expect(await onScreen(TITLE)).toContain("Four things");
});
