import "./gestures.css";
import { type Accessor, createMemo, For, Index, type JSX, Show } from "solid-js";
import type { Box } from "../../deck/index.js";
import type { Session } from "../../session/index.ts";
import type { View } from "../canvas/index.tsx";
import { cursorOf, type Drag, type Trace } from "./drags.ts";
import type { Handle } from "./resize.ts";
import { bounds } from "./snap.ts";

const HANDLES: Record<string, Handle> = {
  n: { x: 0, y: -1 },
  e: { x: 1, y: 0 },
  s: { x: 0, y: 1 },
  w: { x: -1, y: 0 },
  nw: { x: -1, y: -1 },
  ne: { x: 1, y: -1 },
  se: { x: 1, y: 1 },
  sw: { x: -1, y: 1 },
};

/** The handle that an element is part of. */
export const handleAt = (element: Element): Handle | undefined =>
  HANDLES[element.closest("[data-handle]")?.getAttribute("data-handle") ?? ""];

const HIT = 17;
const REACH_IN = 7;
const ROOM_FOR_SIDE = 24;

const px = (box: Box): JSX.CSSProperties => ({
  transform: `translate(${box.x}px, ${box.y}px)`,
  width: `${box.w}px`,
  height: `${box.h}px`,
});

/** Where a handle can be hit along one axis, and where its mark is drawn in there. */
function hitAlong(grip: -1 | 0 | 1, size: number, beside: boolean) {
  const inside = beside ? 0 : Math.min(REACH_IN, size / 4);
  if (grip === 0) {
    const length = Math.min(Math.max(size - 2 * inside, 14), 32);
    return { at: (size - length) / 2, length, mark: length / 2 };
  }
  const outside = HIT - inside;
  return grip === 1
    ? { at: size - inside, length: HIT, mark: inside }
    : { at: -outside, length: HIT, mark: outside };
}

/**
 * The eight handles around a box in screen pixels. A side too short for a
 * handle of its own shows only its corners.
 *
 * @param props `beside` keeps them wholly outside the box, so that the text in it can be clicked up to its edge
 */
function Handles(props: { box: Box; beside: boolean }) {
  return (
    <div class="handles" style={{ transform: `translate(${props.box.x}px, ${props.box.y}px)` }}>
      <For each={Object.entries(HANDLES)}>
        {([name, handle]) => {
          const x = () => hitAlong(handle.x, props.box.w, props.beside);
          const y = () => hitAlong(handle.y, props.box.h, props.beside);
          const fits = () =>
            (handle.x !== 0 || props.box.w >= ROOM_FOR_SIDE) &&
            (handle.y !== 0 || props.box.h >= ROOM_FOR_SIDE);
          return (
            <Show when={fits()}>
              <div
                class="handle"
                data-handle={name}
                style={{
                  transform: `translate(${x().at}px, ${y().at}px)`,
                  width: `${x().length}px`,
                  height: `${y().length}px`,
                  cursor: cursorOf(handle),
                }}
              >
                <i style={{ left: `${x().mark}px`, top: `${y().mark}px` }} />
              </div>
            </Show>
          );
        }}
      </For>
    </div>
  );
}

/**
 * What lies over the open slide: outlines, handles, guide lines and the frame.
 * It undoes the zoom of the slide, so everything in it is in screen pixels, and
 * it rounds to whole ones, so that lines are sharp.
 */
export function Overlay(props: {
  session: Session;
  view: View;
  hovered: string | null;
  drag: Accessor<Drag | null>;
  trace: Accessor<Trace>;
}) {
  const { session, view } = props;
  const blocks = () => session.deck().slides[session.openSlide() ?? ""]?.blocks ?? {};
  const boxOf = (id: string) => session.preview[id] ?? blocks()[id]?.box;

  const corner = createMemo(() => view.toScreen({ x: 0, y: 0, w: 0, h: 0 }));
  function onScreen(box: Box): Box {
    const { x, y, w, h } = view.toScreen(box);
    const left = Math.round(x);
    const top = Math.round(y);
    return {
      x: left - Math.round(corner().x),
      y: top - Math.round(corner().y),
      w: Math.round(x + w) - left,
      h: Math.round(y + h) - top,
    };
  }
  const place = () => {
    const nudge = (at: number) => (Math.round(at) - at) / view.scale();
    return `translate(${nudge(corner().x)}px, ${nudge(corner().y)}px) scale(${1 / view.scale()})`;
  };

  const editing = () => session.editing()?.id;
  const resizable = createMemo(() => {
    if (props.drag() && props.drag()?.kind !== "resize") return null;
    const boxes = session.selection().flatMap((id) => {
      const box = boxOf(id);
      return box && !blocks()[id]?.locked ? [box] : [];
    });
    return boxes.length > 0 ? onScreen(bounds(boxes)) : null;
  });
  const hovered = () => {
    const id = props.hovered;
    if (id === null || props.drag() || session.selection().includes(id)) return undefined;
    return boxOf(id);
  };

  return (
    <div class="gestures" style={{ transform: place() }}>
      <Show when={hovered()}>
        {(box) => <div class="outline hovered" style={px(onScreen(box()))} />}
      </Show>
      <For each={session.selection()}>
        {(id) => (
          <Show when={boxOf(id)}>
            {(box) => (
              <div
                class="outline"
                classList={{ editing: editing() === id }}
                data-selected={id}
                style={px(onScreen(box()))}
              />
            )}
          </Show>
        )}
      </For>
      <Show when={editing() === undefined && resizable()}>
        {(box) => (
          <>
            <Show when={session.selection().length > 1}>
              <div class="outline group" style={px(box())} />
            </Show>
            <Handles box={box()} beside={editing() !== undefined} />
          </>
        )}
      </Show>
      <Index each={props.trace().guides}>
        {(guide) => {
          const line = () => {
            const { axis, at, from, to } = guide();
            return axis === "x"
              ? { x: at, y: from, w: 0, h: to - from }
              : { x: from, y: at, w: to - from, h: 0 };
          };
          return (
            <div
              class={`guide ${guide().axis}`}
              data-guide={guide().axis}
              style={px(onScreen(line()))}
            />
          );
        }}
      </Index>
      <Show when={props.trace().frame}>
        {(frame) => <div class="frame" style={px(onScreen(frame()))} />}
      </Show>
      <Show when={props.drag()}>
        <div class="shield" />
      </Show>
    </div>
  );
}
