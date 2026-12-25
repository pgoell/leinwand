import "./bar.css";
import { createEffect, createMemo, createSignal, type JSX, onCleanup, Show } from "solid-js";
import type { Op } from "../../deck/index.js";
import {
  isPlaced,
  type Placed,
  type Session,
  type ShapeContent,
  type TextContent,
} from "../../session/index.ts";
import type { View } from "../canvas/index.tsx";
import { duplicate, remove, reorder } from "../commands/index.tsx";
import { fitText, type Mark, textMarks } from "../text/index.tsx";
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  BackIcon,
  BoldIcon,
  BulletsIcon,
  DeleteIcon,
  DuplicateIcon,
  FillIcon,
  FrontIcon,
  ItalicIcon,
  MinusIcon,
  NumbersIcon,
  PlusIcon,
  TextColorIcon,
} from "./icons.tsx";
import {
  MAX_FONT_SIZE,
  MIN_FONT_SIZE,
  placeBar,
  stepSize,
  TOOLBAR_CLEARANCE,
  unionBox,
} from "./layout.ts";
import { Palette } from "./palette.tsx";

type SelectedBlock = { id: string; block: Placed };
type TextBlock = { id: string; content: TextContent };
type FillBlock = { id: string; content: TextContent | ShapeContent };
type Popover = "fill" | "color" | null;

const PALETTE_ESTIMATED_HEIGHT = 96;

const ALIGNS: { value: TextContent["align"]; label: string; icon: () => JSX.Element }[] = [
  { value: "left", label: "Align left", icon: AlignLeftIcon },
  { value: "center", label: "Align centre", icon: AlignCenterIcon },
  { value: "right", label: "Align right", icon: AlignRightIcon },
];

const MARKS: { mark: Mark; label: string; icon: () => JSX.Element }[] = [
  { mark: "bold", label: "Bold", icon: BoldIcon },
  { mark: "italic", label: "Italic", icon: ItalicIcon },
  { mark: "bullet", label: "Bullets", icon: BulletsIcon },
  { mark: "number", label: "Numbers", icon: NumbersIcon },
];

function BarButton(props: {
  label: string;
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: JSX.Element;
}): JSX.Element {
  return (
    <button
      type="button"
      classList={{ on: props.on }}
      disabled={props.disabled}
      aria-label={props.label}
      title={props.label}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  );
}

/** The small bar at the selection: fill, text colour, font size, alignment, marks, order. */
export function Bar(props: { session: Session; view: View }): JSX.Element {
  const { session, view } = props;
  const marks = textMarks(session);
  const [popover, setPopover] = createSignal<Popover>(null);
  const [barSize, setBarSize] = createSignal({ w: 200, h: 40 });
  const [barEl, setBarEl] = createSignal<HTMLDivElement | undefined>();

  const selected = createMemo<SelectedBlock[]>(() => {
    const slideId = session.openSlide();
    if (slideId === null) return [];
    const slide = session.deck().slides[slideId];
    if (!slide) return [];
    const result: SelectedBlock[] = [];
    for (const id of session.selection()) {
      const block = slide.blocks[id];
      if (isPlaced(block)) result.push({ id, block });
    }
    return result;
  });

  const [isPressing, setPressing] = createSignal(false);
  const pressed = (event: PointerEvent) =>
    setPressing((event.target as Element).closest?.(".chrome") === null);
  const released = () => setPressing(false);
  window.addEventListener("pointerdown", pressed, true);
  window.addEventListener("pointerup", released, true);
  window.addEventListener("pointercancel", released, true);
  onCleanup(() => {
    window.removeEventListener("pointerdown", pressed, true);
    window.removeEventListener("pointerup", released, true);
    window.removeEventListener("pointercancel", released, true);
  });

  const bounds = createMemo(() =>
    unionBox(selected().map(({ id, block }) => session.preview[id] ?? block.box)),
  );
  const isInView = createMemo(() => {
    const box = bounds();
    if (!box) return false;
    const { x, y, w, h } = view.toScreen(box);
    return x < view.size().w && y < view.size().h && x + w > 0 && y + h > 0;
  });
  const isGesture = () => isPressing() || Object.keys(session.preview).length > 0;
  const visible = createMemo(() => isInView() && (session.editing() !== null || !isGesture()));

  const fillable = createMemo<FillBlock[]>(() =>
    selected().flatMap(({ id, block }) =>
      block.content.type === "shape" || block.content.type === "text"
        ? [{ id, content: block.content }]
        : [],
    ),
  );

  const texts = createMemo<TextBlock[]>(() =>
    selected().flatMap(({ id, block }) =>
      block.content.type === "text" ? [{ id, content: block.content }] : [],
    ),
  );

  const currentFill = createMemo(
    () => fillable().find((item) => item.content.fill !== undefined)?.content.fill,
  );
  const firstText = createMemo(() => texts()[0]?.content);

  const position = createMemo(() => {
    const box = bounds();
    if (!box) return { x: 0, y: 0, placed: "above" as const };
    return placeBar(view.toScreen(box), barSize(), view.size());
  });

  const flipPaletteUp = createMemo(() => {
    const pos = position();
    const h = barSize().h;
    const roomAbove = pos.y - 8 - PALETTE_ESTIMATED_HEIGHT >= TOOLBAR_CLEARANCE;
    const roomBelow = pos.y + h + 8 + PALETTE_ESTIMATED_HEIGHT <= view.size().h - 8;
    if (pos.placed === "above") return roomAbove || !roomBelow;
    return !roomBelow && roomAbove;
  });

  createEffect(() => {
    session.selection();
    setPopover(null);
  });

  createEffect(() => {
    if (!visible()) {
      setPopover(null);
      return;
    }
    const element = barEl();
    if (!element) return;
    const measure = () => {
      const w = element.offsetWidth;
      const h = element.offsetHeight;
      if (w > 0 && h > 0) setBarSize({ w, h });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    onCleanup(() => observer.disconnect());
  });

  createEffect(() => {
    if (!popover()) return;
    const onDown = (event: PointerEvent) => {
      const element = barEl();
      if (element && event.target instanceof Node && element.contains(event.target)) return;
      setPopover(null);
    };
    window.addEventListener("pointerdown", onDown, true);
    onCleanup(() => window.removeEventListener("pointerdown", onDown, true));
  });

  function commitFor(ids: string[], path: string, value?: unknown) {
    if (ids.length === 0) return;
    const ops: Op[] = ids.map((id) =>
      value === undefined ? { t: "set", id, path } : { t: "set", id, path, value },
    );
    session.commit(ops);
  }

  function setFill(color: string) {
    commitFor(
      fillable().map((item) => item.id),
      "content/fill",
      color,
    );
    setPopover(null);
  }

  function clearFill() {
    commitFor(
      texts().map((item) => item.id),
      "content/fill",
    );
    setPopover(null);
  }

  function setTextColor(color: string) {
    commitFor(
      texts().map((item) => item.id),
      "content/color",
      color,
    );
    setPopover(null);
  }

  function changeSize(direction: -1 | 1) {
    session.commit(
      texts().map(({ id, content }) => ({
        t: "set",
        id,
        path: "content/size",
        value: stepSize(content.size, direction),
      })),
    );
    fitText(
      session,
      texts().map(({ id }) => id),
    );
  }

  function setAlign(align: TextContent["align"]) {
    commitFor(
      texts().map((item) => item.id),
      "content/align",
      align,
    );
  }

  function onBarPointerDown(event: PointerEvent) {
    if ((event.target as Element).closest('input[type="color"]')) return;
    event.preventDefault();
  }

  return (
    <Show when={visible()}>
      <div
        ref={(el) => setBarEl(el)}
        class="chrome panel bar"
        style={{
          transform: `translate(${Math.round(position().x)}px, ${Math.round(position().y)}px)`,
        }}
        onPointerDown={onBarPointerDown}
      >
        <Show when={fillable().length > 0}>
          <div class="bar-anchor">
            <BarButton
              label="Fill"
              on={popover() === "fill"}
              onClick={() => setPopover((open) => (open === "fill" ? null : "fill"))}
            >
              <FillIcon color={currentFill()} />
            </BarButton>
            <Show when={popover() === "fill"}>
              <Palette
                value={currentFill()}
                allowNone={texts().length > 0}
                flipUp={flipPaletteUp()}
                onPick={setFill}
                onClear={clearFill}
              />
            </Show>
          </div>
        </Show>

        <Show when={firstText()}>
          {(text) => (
            <>
              <div class="bar-anchor">
                <BarButton
                  label="Text colour"
                  on={popover() === "color"}
                  onClick={() => setPopover((open) => (open === "color" ? null : "color"))}
                >
                  <TextColorIcon color={text().color} />
                </BarButton>
                <Show when={popover() === "color"}>
                  <Palette value={text().color} flipUp={flipPaletteUp()} onPick={setTextColor} />
                </Show>
              </div>

              <div class="divider" />

              <BarButton
                label="Smaller text"
                disabled={texts().every(({ content }) => content.size <= MIN_FONT_SIZE)}
                onClick={() => changeSize(-1)}
              >
                <MinusIcon />
              </BarButton>
              <span class="bar-size">{text().size}</span>
              <BarButton
                label="Larger text"
                disabled={texts().every(({ content }) => content.size >= MAX_FONT_SIZE)}
                onClick={() => changeSize(1)}
              >
                <PlusIcon />
              </BarButton>

              <div class="divider" />

              {ALIGNS.map(({ value, label, icon }) => (
                <BarButton
                  label={label}
                  on={text().align === value}
                  onClick={() => setAlign(value)}
                >
                  {icon()}
                </BarButton>
              ))}

              <div class="divider" />

              {MARKS.map(({ mark, label, icon }) => (
                <BarButton label={label} on={marks.isOn(mark)} onClick={() => marks.toggle(mark)}>
                  {icon()}
                </BarButton>
              ))}
            </>
          )}
        </Show>

        <Show when={fillable().length > 0}>
          <div class="divider" />
        </Show>

        <BarButton label="Bring to front" onClick={() => reorder(session, "front")}>
          <FrontIcon />
        </BarButton>
        <BarButton label="Send to back" onClick={() => reorder(session, "back")}>
          <BackIcon />
        </BarButton>
        <BarButton label="Duplicate" onClick={() => duplicate(session)}>
          <DuplicateIcon />
        </BarButton>
        <BarButton label="Delete" onClick={() => remove(session)}>
          <DeleteIcon />
        </BarButton>
      </div>
    </Show>
  );
}
