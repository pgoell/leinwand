import { type Accessor, createEffect, createSignal, onCleanup, untrack } from "solid-js";
import type { View } from "../canvas/index.tsx";
import type { Drag, Keys, Trace } from "./drags.ts";

const THRESHOLD = 3;
const NOTHING: Trace = { guides: [] };

type Hand = Keys & { x: number; y: number };
type Press = { pointer: number; x: number; y: number; drag: Drag; click: () => void };

const handOf = (event: PointerEvent): Hand => ({
  x: event.clientX,
  y: event.clientY,
  shift: event.shiftKey,
  alt: event.altKey,
});

/**
 * One press of the pointer, from down to up: a click, or a drag once it has
 * gone 3 screen pixels. While a drag goes on it follows the pointer, Shift,
 * Alt and the camera, and it keeps every key from the rest of the editor.
 *
 * @param holder catches the pointer, so that a drag goes on outside the window
 */
export function createGrip(view: View, holder: Accessor<HTMLElement>) {
  const [hand, setHand] = createSignal<Hand>({ x: 0, y: 0, shift: false, alt: false });
  const [drag, setDrag] = createSignal<Drag | null>(null);
  const [trace, setTrace] = createSignal<Trace>(NOTHING);
  let press: Press | null = null;

  createEffect(() => {
    const going = drag();
    if (!going) return;
    const { x, y, ...keys } = hand();
    const point = view.toSlide(x, y);
    setTrace(untrack(() => going.to(point, keys)));
  });

  function end(how: "drop" | "cancel") {
    const going = drag();
    const held = press;
    press = null;
    setDrag(null);
    setTrace(NOTHING);
    if (going) going[how]();
    else if (how === "drop") held?.click();
  }

  function follow(event: PointerEvent) {
    if (!press || event.pointerId !== press.pointer) return;
    setHand(handOf(event));
    const gone = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (!drag() && gone >= THRESHOLD) setDrag(press.drag);
  }

  function letGo(event: PointerEvent) {
    if (event.pointerId !== press?.pointer) return;
    follow(event);
    end("drop");
  }

  function lose(event: PointerEvent) {
    if (event.pointerId === press?.pointer) end("cancel");
  }

  function key(event: KeyboardEvent) {
    if (!drag()) return;
    event.stopImmediatePropagation();
    if (event.key === "Alt" || event.key === "Escape") event.preventDefault();
    if (event.key === "Escape" && event.type === "keydown") {
      const pointer = press?.pointer;
      end("cancel");
      if (pointer !== undefined) holder().releasePointerCapture(pointer);
    } else {
      setHand({ ...hand(), shift: event.shiftKey, alt: event.altKey });
    }
  }

  window.addEventListener("keydown", key, true);
  window.addEventListener("keyup", key, true);
  onCleanup(() => {
    window.removeEventListener("keydown", key, true);
    window.removeEventListener("keyup", key, true);
    if (drag()) end("cancel");
  });

  return {
    drag,
    trace,
    isHeld: () => press !== null,
    /** Starts a press. `click` runs on the release if it never became a drag. */
    take(event: PointerEvent, next: Drag, click: () => void = () => {}) {
      press = { pointer: event.pointerId, x: event.clientX, y: event.clientY, drag: next, click };
      holder().setPointerCapture(event.pointerId);
    },
    listen() {
      const element = holder();
      element.addEventListener("pointermove", follow);
      element.addEventListener("pointerup", letGo);
      element.addEventListener("pointercancel", lose);
      element.addEventListener("lostpointercapture", lose);
      onCleanup(() => {
        element.removeEventListener("pointermove", follow);
        element.removeEventListener("pointerup", letGo);
        element.removeEventListener("pointercancel", lose);
        element.removeEventListener("lostpointercapture", lose);
      });
    },
  };
}
