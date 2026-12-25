import type { Page } from "playwright";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { Caret, Content, Para, Session } from "../../../src/session/index.ts";
import { app, boxOf, MOD, openPointOf, pick } from "../app.ts";

declare const leinwand: Session;

const { open } = app();
let page: Page;
beforeEach(async () => {
  page = await open();
});
afterEach(() => page.close());

const TITLE = "s2b1";
const BODY = "s2b6";

/** Opens a text as a person does: a double-click where the caret should go, Enter for all of it. */
async function startTyping(id: string, caret: Caret = "end") {
  if (caret === "all") {
    await pick(page, [id]);
    await page.keyboard.press("Enter");
    return;
  }
  const { x, y } = caret === "end" ? await openPointOf(page, id) : caret;
  await page.mouse.dblclick(x, y);
  if (caret === "end") await page.keyboard.press(`${MOD}+End`);
}
const type = (text: string) => page.keyboard.type(text);
const press = (key: string) => page.keyboard.press(key);
const undo = () => page.keyboard.press(`${MOD}+z`);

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

/** The screen without what the editor draws around a selection. */
const slideOnly = () => page.screenshot({ style: ".gestures, .chrome { visibility: hidden }" });

for (const align of ["left", "center", "right"] as const) {
  test(`nothing moves when typing starts and ends, aligned ${align}`, async () => {
    await setContent(BODY, { paras: VARIED, align });
    const before = await slideOnly();
    await startTyping(BODY);
    expect((await slideOnly()).equals(before)).toBe(true);
    await press("Escape");
    expect(await editing()).toBe(null);
    expect((await slideOnly()).equals(before)).toBe(true);
  });
}

test("what is typed looks the same once the typing has ended", async () => {
  await startTyping(BODY);
  await type(" fi ffl  \n- x");
  await press("Shift+Enter");
  const before = await slideOnly();
  await press("Escape");
  expect((await slideOnly()).equals(before)).toBe(true);
});

test("a stretch of typing lands after a pause, as one step of undo", async () => {
  const start = await version();
  await startTyping(TITLE);
  await type(", and more");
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
  await type("good ");
  await press(`${MOD}+z`);
  expect(await onScreen(TITLE)).toBe("Three things this season");
  await press(`${MOD}+Shift+z`);
  expect(await onScreen(TITLE)).toBe("Three good things this season");
  await type("new ");
  await press("Escape");
  expect(await parasOf(TITLE)).toEqual(plain("Three good new things this season"));
});

test("Escape keeps what was typed, and the block stays selected", async () => {
  await startTyping(TITLE);
  await type("!");
  await press("Escape");
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season!"));
  expect(await page.evaluate(() => leinwand.selection())).toEqual([TITLE]);
  await undo();
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season"));
});

test("selecting something else, or leaving the slide, keeps what was typed", async () => {
  await startTyping(TITLE);
  await type("1");
  await page.evaluate(() => leinwand.select(["s2b2"]));
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season1"));
  await startTyping(TITLE);
  await type("2");
  await startTyping(BODY);
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season12"));
  await type(" Yes.");
  await page.evaluate(() => leinwand.open(null));
  expect(await parasOf(BODY)).toEqual(
    plain("Six sea kayaks replace the oldest of the fleet. Yes."),
  );
  expect(await onScreen(BODY)).toContain("Yes.");
});

test("a click beside the slide ends the typing and keeps it", async () => {
  await startTyping(TITLE);
  await type("!");
  await page.mouse.click(20, 500);
  expect(await editing()).toBe(null);
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season!"));
});

test("a text that was emptied goes away, and one undo brings all of it back", async () => {
  const start = await version();
  await startTyping(TITLE, "all");
  await press("Backspace");
  await press("Escape");
  expect(await blockNow(TITLE)).toBeUndefined();
  expect(await page.evaluate(() => leinwand.selection())).toEqual([]);
  expect(await page.locator(`[data-block="${TITLE}"]`).count()).toBe(0);
  expect(await version()).toBe(start + 1);
  await undo();
  expect(await onScreen(TITLE)).toBe("Three things this season");
});

test("an emptied text goes away also when something else is selected", async () => {
  await startTyping(TITLE, "all");
  await press("Delete");
  await page.evaluate(() => leinwand.select(["s2b2"]));
  expect(await blockNow(TITLE)).toBeUndefined();
  expect(await page.evaluate(() => leinwand.selection())).toEqual(["s2b2"]);
  await undo();
  expect(await onScreen(TITLE)).toBe("Three things this season");
});

test("the key that starts the typing lands in the text, also in a new block", async () => {
  await pick(page, [TITLE]);
  await type("xyz");
  expect(await onScreen(TITLE)).toBe("Three things this seasonxyz");
  await press("Escape");
  await page.getByRole("button", { name: "Add text", exact: true }).click();
  const fresh = (await editing()) ?? "";
  await type("new");
  expect(await onScreen(fresh)).toBe("new");
  await press("Escape");
  expect(await parasOf(fresh)).toEqual(plain("new"));
});

test("the caret opens where the person pointed, or around everything", async () => {
  for (const [line, offset] of [
    [0, 0],
    [0, 12],
    [0, 30],
  ] as const) {
    await startTyping(BODY, await pointAt(BODY, line, offset));
    await type("|");
    expect((await onScreen(BODY)).indexOf("|")).toBe(offset);
    await press("Backspace");
    await press("Escape");
  }
  await startTyping(BODY, "all");
  await type("Gone");
  expect(await onScreen(BODY)).toBe("Gone");
});

test("the caret opens at the point also when something lies over the slide", async () => {
  const point = await pointAt(BODY, 0, 12);
  await page.evaluate(() => {
    const cover = document.createElement("div");
    cover.style.cssText = "position:fixed;inset:0;z-index:9";
    document.body.append(cover);
  });
  await page.evaluate((caret) => leinwand.edit("s2b6", caret), point);
  await type("|");
  expect((await onScreen(BODY)).indexOf("|")).toBe(12);
});

test("a point below the text opens it at its last line", async () => {
  const last = await pointAt(BODY, 0, 46);
  await startTyping(BODY, { x: last.x + 40, y: last.y + 90 });
  await type("|");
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
  await type("boats");
  expect(await onScreen(BODY)).toBe("Six boats replace the oldest of the fleet.");
  const spot = await pointAt(BODY, 0, 3);
  await page.mouse.click(spot.x, spot.y);
  await type("ty");
  expect(await onScreen(BODY)).toBe("Sixty boats replace the oldest of the fleet.");
  await page.mouse.dblclick(spot.x + 30, spot.y);
  expect(await page.evaluate(() => getSelection()?.toString())).toBe("boats");
});

test("bold and italic from the keyboard, each a step of its own", async () => {
  await startTyping(TITLE);
  await type(" is ");
  await press(`${MOD}+b`);
  await type("on");
  await press(`${MOD}+b`);
  await type("!");
  await press("Escape");
  expect((await parasOf(TITLE))?.[0]?.runs).toEqual([
    { text: "Three things this season is " },
    { text: "on", bold: true },
    { text: "!" },
  ]);
  await startTyping(TITLE, "all");
  await press(`${MOD}+i`);
  expect((await parasOf(TITLE))?.[0]?.runs.every(({ italic }) => italic)).toBe(true);
  await press(`${MOD}+z`);
  expect((await parasOf(TITLE))?.[0]?.runs.some(({ italic }) => italic)).toBe(false);
});

test("Enter keeps bold going into the next paragraph", async () => {
  await startTyping(TITLE);
  await press(`${MOD}+b`);
  await press("Enter");
  await type("x");
  await press("Escape");
  expect((await parasOf(TITLE))?.[1]?.runs).toEqual([{ text: "x", bold: true }]);
});

test("Enter in a list goes on with it, and on an empty item leaves it", async () => {
  await setContent(BODY, { paras: bullets("a", "c") });
  await startTyping(BODY, "all");
  await press("ArrowLeft");
  await press("End");
  await type("\nb\n");
  expect(await page.locator(`[data-block="${BODY}"] li`).count()).toBe(4);
  await type("\nout");
  await press("Escape");
  expect(await parasOf(BODY)).toEqual([...bullets("a", "b"), ...plain("out"), ...bullets("c")]);
  await undo();
  expect(await parasOf(BODY)).toEqual(bullets("a", "c"));
});

test("Backspace at the start of an item leaves the list, and then joins the lines", async () => {
  await setContent(BODY, { paras: bullets("a", "b", "c") });
  await startTyping(BODY, await pointAt(BODY, 1, 0));
  await press("Backspace");
  expect(await page.locator(`[data-block="${BODY}"] ul`).count()).toBe(2);
  await press("Backspace");
  await type("-");
  await press("End");
  await press("Delete");
  await press("Escape");
  expect(await parasOf(BODY)).toEqual(bullets("a-bc"));
});

test("Shift+Enter breaks the line inside the paragraph, and typing goes on there", async () => {
  await startTyping(TITLE, "all");
  await type("one");
  await press("Shift+Enter");
  await type("two");
  await press("Shift+Enter");
  await press("Shift+Enter");
  await type("x");
  await press("Backspace");
  await press("Backspace");
  await type("three");
  await press("Escape");
  expect(await parasOf(TITLE)).toEqual(plain("one\ntwo\nthree"));
});

test("typing and cutting over paragraphs of different kinds leaves one", async () => {
  await setContent(BODY, { paras: [...plain("ab"), ...bullets("cd", "ef")] });
  await startTyping(BODY, await pointAt(BODY, 0, 1));
  const to = await pointAt(BODY, 1, 1);
  await page.keyboard.down("Shift");
  await page.mouse.click(to.x, to.y);
  await page.keyboard.up("Shift");
  await type("X");
  await press(`${MOD}+z`);
  await press(`${MOD}+Shift+z`);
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
  await press(`${MOD}+x`);
  expect((await onScreen(BODY)).trim()).toBe("");
  const before = await version();
  await press(`${MOD}+v`);
  expect(await version()).toBe(before);
  await press("Escape");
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
  await press("Escape");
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
  await type("b");
  await paste({ "text/plain": "x\r\ny" });
  expect(await parasOf(BODY)).toEqual(bullets("abx", "yd"));
  await press(`${MOD}+z`);
  expect(await parasOf(BODY)).toEqual(bullets("abd"));
});

test("the box grows with its text, in the same step, and never shrinks", async () => {
  const start = await boxOf(page, TITLE);
  await startTyping(TITLE);
  await type("\nand\nmore");
  const grown = await boxOf(page, TITLE);
  expect(grown.h).toBeGreaterThan(start.h);
  await press("Escape");
  expect((await blockNow(TITLE))?.box).toEqual(grown);
  await startTyping(TITLE);
  for (const _ of "\nmore") await press("Backspace");
  await press("Escape");
  expect((await blockNow(TITLE))?.box).toEqual(grown);
  await undo();
  await undo();
  expect(await boxOf(page, TITLE)).toEqual(start);
  expect(await onScreen(TITLE)).toBe("Three things this season");
});

test("a box that grew while typing goes back when the text does", async () => {
  const start = await boxOf(page, TITLE);
  await startTyping(TITLE);
  await type("\nab");
  expect((await boxOf(page, TITLE)).h).toBeGreaterThan(start.h);
  for (const _ of "\nab") await press("Backspace");
  expect(await boxOf(page, TITLE)).toEqual(start);
});

test("the slide does not scroll when the caret goes past its edge", async () => {
  await startTyping(BODY);
  const before = await page.locator(".slide.open").boundingBox();
  await type("\n".repeat(30));
  await type("down here");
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
  await type("!");
  await page.evaluate(() =>
    leinwand.commit([{ t: "set", id: "s2b1", path: "content/align", value: "center" }]),
  );
  await type("?");
  await press("Escape");
  expect((await blockNow(TITLE))?.content).toMatchObject({
    align: "center",
    paras: plain("Three things this season!?"),
  });
});

test("keys, the clipboard and presses in the text stay there", async () => {
  await startTyping(TITLE);
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    for (const name of ["keydown", "keyup", "copy", "cut", "paste", "pointerdown", "dblclick"])
      window.addEventListener(name, (event) => seen.push(event.type));
  });
  for (const key of [
    "Delete",
    "ArrowLeft",
    "Tab",
    "a",
    ...["a", "c", "x", "v", "d"].map((k) => `${MOD}+${k}`),
  ])
    await press(key);
  const middle = await pointAt(TITLE, 0, 5);
  await page.mouse.dblclick(middle.x, middle.y);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  expect(await editing()).toBe(TITLE);
  await type("Four");
  expect(await onScreen(TITLE)).toContain("Four things");
});

test("a pause while an input method composes keeps the composition going", async () => {
  await startTyping(TITLE);
  const start = await version();
  const input = await page.context().newCDPSession(page);
  await input.send("Input.imeSetComposition", { text: "にほ", selectionStart: 2, selectionEnd: 2 });
  await landed(start);
  await input.send("Input.imeSetComposition", {
    text: "にほん",
    selectionStart: 3,
    selectionEnd: 3,
  });
  await input.send("Input.insertText", { text: "日本" });
  await press("Escape");
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season日本"));
});

test("an undo button takes back what was typed just now, and typing goes on", async () => {
  await page.evaluate(() => {
    const button = document.createElement("button");
    button.id = "take-back";
    button.style.cssText = "position:fixed;left:0;top:0;z-index:9";
    button.textContent = "Undo";
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => leinwand.undo());
    document.body.append(button);
  });
  await startTyping(TITLE);
  await type(" gone");
  await page.click("#take-back");
  await type("!");
  await press("Escape");
  expect(await parasOf(TITLE)).toEqual(plain("Three things this season!"));
});
