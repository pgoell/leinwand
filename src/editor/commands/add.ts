import { createSignal } from "solid-js";
import type { Session, ShapeContent } from "../../session/index.ts";
import { centred, place } from "./blocks.ts";

export const PICTURE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

const TEXT_SIZE = 40;
const INK = "#1d2733";
const LINE_HEIGHT = 1.25;
const SHAPES = {
  rect: { fill: "#1f5673", w: 480, h: 320 },
  ellipse: { fill: "#e4572e", w: 320, h: 320 },
};

const [failed, setFailed] = createSignal(false);

/** Whether the last picture could not be added. */
export const pictureFailed = failed;

/** An empty text in the middle of the open slide, ready to type in. */
export function addText(session: Session) {
  const slideId = session.openSlide();
  if (slideId === null) return;
  const [id] = place(session, slideId, [
    {
      box: centred(session.deck(), 800, 66),
      content: {
        type: "text",
        paras: [{ runs: [{ text: "" }] }],
        size: TEXT_SIZE,
        color: INK,
        align: "left",
      },
    },
  ]);
  if (id) session.edit(id, "all");
}

export function addShape(session: Session, shape: ShapeContent["shape"]) {
  const slideId = session.openSlide();
  if (slideId === null) return;
  const { fill, w, h } = SHAPES[shape];
  place(session, slideId, [
    { box: centred(session.deck(), w, h), content: { type: "shape", shape, fill } },
  ]);
}

function measured(lines: string[], size: number, maxWidth: number) {
  const probe = document.createElement("div");
  probe.className = "text";
  Object.assign(probe.style, {
    position: "fixed",
    visibility: "hidden",
    width: "max-content",
    maxWidth: `${maxWidth}px`,
    minHeight: "0",
    fontSize: `${size}px`,
    lineHeight: String(LINE_HEIGHT),
  });
  for (const line of lines) {
    const para = document.createElement("p");
    para.textContent = line || "\u200b";
    probe.append(para);
  }
  document.body.append(probe);
  const { width, height } = probe.getBoundingClientRect();
  probe.remove();
  return { w: Math.ceil(width) + 1, h: Math.ceil(height) };
}

/** A text from elsewhere, in a box as large as it needs and in a size that fits on the slide. */
export function addPlainText(session: Session, text: string) {
  const slideId = session.openSlide();
  const lines = text
    .replace(/\r\n?/g, "\n")
    .replace(/^\n+|\s+$/g, "")
    .split("\n");
  if (slideId === null || lines.join("") === "") return;
  const deck = session.deck();
  const room = { w: deck.size.w * 0.7, h: deck.size.h * 0.85 };
  let size = TEXT_SIZE;
  let need = measured(lines, size, room.w);
  while (need.h > room.h && size > 12) {
    size -= 4;
    need = measured(lines, size, room.w);
  }
  place(session, slideId, [
    {
      box: centred(deck, need.w, need.h),
      content: {
        type: "text",
        paras: lines.map((line) => ({ runs: [{ text: line }] })),
        size,
        color: INK,
        align: "left",
      },
    },
  ]);
}

async function upload(file: File) {
  const picture = await createImageBitmap(file);
  const { width, height } = picture;
  picture.close();
  const response = await fetch("/assets", {
    method: "POST",
    headers: { "content-type": file.type },
    body: file,
  });
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  const { asset } = (await response.json()) as { asset: string };
  return { asset, width, height };
}

/** Sends a picture to the server and puts it on the slide that is open now. */
export async function addPicture(session: Session, file: File) {
  const slideId = session.openSlide();
  if (slideId === null) return;
  setFailed(false);
  try {
    const { asset, width, height } = await upload(file);
    const scale = Math.min(1, 800 / width, 600 / height);
    const w = Math.max(Math.round(width * scale), 1);
    const h = Math.max(Math.round(height * scale), 1);
    place(session, slideId, [
      { box: centred(session.deck(), w, h), content: { type: "image", asset } },
    ]);
  } catch {
    setFailed(true);
    setTimeout(() => setFailed(false), 5000);
  }
}
