import { type Accessor, createEffect, createSignal, on, onCleanup } from "solid-js";

export type Camera = { x: number; y: number; k: number };
type Size = { w: number; h: number };
type Rect = { x: number; y: number; w: number; h: number };

const GAP = 0.12;
const MIN_ZOOM = 0.02;
const MAX_ZOOM = 8;
const FLIGHT_MS = 180;
/** A pinch sends small steps and a mouse wheel steps of 100 and more: both zoom by at most a fifth at once. */
const WHEEL_NOTCH = 20;

/** How many slides lie side by side: a handful in one row, more in a grid about as wide as a screen. */
export const columnsFor = (count: number) =>
  count <= 5 ? count : Math.ceil(Math.sqrt(count * 1.6));

/** Where slide number `index` lies in the world, in slide pixels. */
export function slot(index: number, count: number, slide: Size): Rect {
  const columns = Math.max(columnsFor(count), 1);
  return {
    x: (index % columns) * slide.w * (1 + GAP),
    y: Math.floor(index / columns) * slide.h * (1 + GAP),
    w: slide.w,
    h: slide.h,
  };
}

/** The rect that holds every slide. */
export function world(count: number, slide: Size): Rect {
  const last = slot(count - 1, count, slide);
  const right = slot(Math.min(count, columnsFor(count)) - 1, count, slide);
  return { x: 0, y: 0, w: right.x + slide.w, h: last.y + slide.h };
}

function fit(rect: Rect, viewport: Size, pad: { top: number; side: number; bottom: number }) {
  const room = { w: viewport.w - 2 * pad.side, h: viewport.h - pad.top - pad.bottom };
  const k = Math.max(Math.min(room.w / rect.w, room.h / rect.h), MIN_ZOOM);
  return {
    k,
    x: pad.side + (room.w - rect.w * k) / 2 - rect.x * k,
    y: pad.top + (room.h - rect.h * k) / 2 - rect.y * k,
  };
}

const OVERVIEW_PAD = { top: 88, side: 56, bottom: 56 };
const OPEN_PAD = { top: 104, side: 72, bottom: 72 };

/**
 * The camera over the world of slides. It flies to the open slide, or to all
 * slides when none is open, and the wheel moves it from there.
 *
 * @param target the rect to show, and whether it is one open slide
 */
export function createCamera(
  viewport: Accessor<Size>,
  target: Accessor<{ rect: Rect; open: boolean }>,
) {
  const aim = () => fit(target().rect, viewport(), target().open ? OPEN_PAD : OVERVIEW_PAD);
  const [camera, setCamera] = createSignal<Camera>(aim());
  const [flying, setFlying] = createSignal(false);
  let frame = 0;

  function flyTo(to: Camera) {
    cancelAnimationFrame(frame);
    const from = camera();
    const start = performance.now();
    setFlying(true);
    const step = (now: number) => {
      const t = Math.min((now - start) / FLIGHT_MS, 1);
      const eased = 1 - (1 - t) ** 3;
      const k = from.k * (to.k / from.k) ** eased;
      const along = to.k === from.k ? eased : (k - from.k) / (to.k - from.k);
      setCamera({ k, x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along });
      if (t < 1) frame = requestAnimationFrame(step);
      else setFlying(false);
    };
    frame = requestAnimationFrame(step);
  }

  createEffect(on(target, () => flyTo(aim()), { defer: true }));
  createEffect(
    on(
      viewport,
      () => {
        cancelAnimationFrame(frame);
        setFlying(false);
        setCamera(aim());
      },
      { defer: true },
    ),
  );
  onCleanup(() => cancelAnimationFrame(frame));

  function wheel(event: WheelEvent) {
    event.preventDefault();
    cancelAnimationFrame(frame);
    setFlying(false);
    const { x, y, k } = camera();
    if (!event.ctrlKey && !event.metaKey) {
      setCamera({ k, x: x - event.deltaX, y: y - event.deltaY });
      return;
    }
    const turn = Math.max(Math.min(event.deltaY, WHEEL_NOTCH), -WHEEL_NOTCH);
    const next = Math.min(Math.max(k * Math.exp(-turn * 0.01), MIN_ZOOM), MAX_ZOOM);
    setCamera({
      k: next,
      x: event.clientX - ((event.clientX - x) * next) / k,
      y: event.clientY - ((event.clientY - y) * next) / k,
    });
  }

  return { camera, flying, wheel };
}
