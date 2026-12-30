import { onCleanup } from "solid-js";
import type { Content, Para, Session } from "../../session/index.ts";
import { addPicture, addPlainText, PICTURE_TYPES } from "./add.ts";
import { type Loose, place, remove, selectedBlocks } from "./blocks.ts";

const OWN_TYPE = "application/x-leinwand-blocks";

type Unknown = Record<string, unknown>;

const isText = (value: unknown): value is string => typeof value === "string";
const isObject = (value: unknown): value is Unknown => typeof value === "object" && value !== null;
const isList = (value: unknown, test: (each: unknown) => boolean) =>
  Array.isArray(value) && value.every(test);

const isRun = (run: unknown) => isObject(run) && isText(run.text);
const isPara = (para: unknown) => isObject(para) && isList(para.runs, isRun);

const CONTENTS: Record<Content["type"], (content: Unknown) => boolean> = {
  text: ({ paras, size, color, align, fill }) =>
    isList(paras, isPara) &&
    Number.isFinite(size) &&
    isText(color) &&
    isText(align) &&
    (fill === undefined || isText(fill)),
  shape: ({ shape, fill }) => isText(shape) && isText(fill),
  image: ({ asset }) => isText(asset),
};

const isLoose = (block: unknown) =>
  isObject(block) &&
  isObject(block.box) &&
  [block.box.x, block.box.y, block.box.w, block.box.h].every(Number.isFinite) &&
  isObject(block.content) &&
  isText(block.content.type) &&
  Object.hasOwn(CONTENTS, block.content.type) &&
  CONTENTS[block.content.type as Content["type"]](block.content);

/** Any web page can put data of our type on the clipboard, so it is checked like a stranger's. */
function readBlocks(json: string): Loose[] {
  try {
    const blocks: unknown = JSON.parse(json);
    return isList(blocks, isLoose) ? (blocks as Loose[]) : [];
  } catch {
    return [];
  }
}

const plain = (paras: Para[]) =>
  paras.map(({ runs }) => runs.map(({ text }) => text).join("")).join("\n");

/** Office programs put a picture of a copied text beside the text. The text is what is meant. */
function pictureIn(data: DataTransfer) {
  if (data.getData("text/plain") && data.getData("text/html")) return undefined;
  return [...data.files].find(({ type }) => PICTURE_TYPES.includes(type));
}

/**
 * Copy, cut and paste of the selected blocks, of pictures and of text.
 *
 * @param isTyping whether an event belongs to a text or a field, which then keeps it
 */
export function installClipboard(session: Session, isTyping: (event: Event) => boolean) {
  function copy(event: ClipboardEvent) {
    const blocks = selectedBlocks(session).map(([, { box, content }]) => ({ box, content }));
    if (isTyping(event) || !event.clipboardData || blocks.length === 0) return;
    event.preventDefault();
    event.clipboardData.setData(OWN_TYPE, JSON.stringify(blocks));
    const text = blocks
      .flatMap(({ content }) => (content.type === "text" ? [plain(content.paras)] : []))
      .join("\n\n");
    if (text) event.clipboardData.setData("text/plain", text);
    if (event.type === "cut") remove(session);
  }

  function paste(event: ClipboardEvent) {
    const slideId = session.openSlide();
    const data = event.clipboardData;
    if (isTyping(event) || !data || slideId === null) return;
    event.preventDefault();
    const own = data.getData(OWN_TYPE);
    const picture = pictureIn(data);
    if (own) place(session, slideId, readBlocks(own));
    else if (picture) addPicture(session, picture);
    else addPlainText(session, data.getData("text/plain"));
  }

  document.addEventListener("copy", copy);
  document.addEventListener("cut", copy);
  document.addEventListener("paste", paste);
  onCleanup(() => {
    document.removeEventListener("copy", copy);
    document.removeEventListener("cut", copy);
    document.removeEventListener("paste", paste);
  });
}
