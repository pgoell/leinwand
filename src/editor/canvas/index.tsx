import "./canvas.css";
import {
  type Accessor,
  createMemo,
  createSignal,
  For,
  type JSX,
  onCleanup,
  onMount,
} from "solid-js";
import type { Box } from "../../deck/index.js";
import { type Session, slideIds } from "../../session/index.ts";
import { createCamera, slot, world } from "./camera.ts";
import { SlideView } from "./slide.tsx";

/** How the open slide lies on the screen. Every accessor follows the camera. */
export type View = {
  /** Screen pixels per slide pixel. */
  scale: Accessor<number>;
  /** A point of the screen, as `clientX` and `clientY`, on the open slide in slide pixels. */
  toSlide(clientX: number, clientY: number): { x: number; y: number };
  /** A box on the open slide in screen pixels. */
  toScreen(box: Box): Box;
  /** The size of the window that shows the slides. */
  size: Accessor<{ w: number; h: number }>;
};

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/**
 * The slides side by side, and the camera that zooms into one.
 *
 * @param props `overlay` is drawn on the open slide in slide pixels, `children` over everything in screen pixels
 */
export function Canvas(props: {
  session: Session;
  overlay: (view: View) => JSX.Element;
  children: (view: View) => JSX.Element;
}) {
  const { session } = props;
  const [size, setSize] = createSignal({ w: window.innerWidth, h: window.innerHeight });
  const ids = createMemo(() => slideIds(session.deck()), undefined, { equals: sameList });
  const slideSize = createMemo(() => session.deck().size);
  const place = (id: string) => slot(Math.max(ids().indexOf(id), 0), ids().length, slideSize());

  const target = createMemo(() => {
    const open = session.openSlide();
    if (open !== null) return { rect: place(open), open: true };
    return { rect: world(ids().length, slideSize()), open: false };
  });
  const { camera, flying, wheel } = createCamera(size, target);

  const origin = createMemo(() => {
    const open = session.openSlide();
    return open === null ? { x: 0, y: 0 } : place(open);
  });
  const view: View = {
    scale: () => camera().k,
    size,
    toSlide: (clientX, clientY) => ({
      x: (clientX - camera().x) / camera().k - origin().x,
      y: (clientY - camera().y) / camera().k - origin().y,
    }),
    toScreen: (box) => ({
      x: camera().x + (origin().x + box.x) * camera().k,
      y: camera().y + (origin().y + box.y) * camera().k,
      w: box.w * camera().k,
      h: box.h * camera().k,
    }),
  };

  let viewport: HTMLDivElement | undefined;
  onMount(() => {
    const resize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", resize);
    viewport?.addEventListener("wheel", wheel, { passive: false });
    onCleanup(() => window.removeEventListener("resize", resize));
  });

  return (
    <div
      class="viewport"
      ref={viewport}
      onPointerDown={(event) => {
        if ((event.target as Element).closest(".slide.open, .chrome")) return;
        session.select([]);
      }}
    >
      <div
        class="world"
        classList={{ flying: flying() }}
        style={{ transform: `translate(${camera().x}px, ${camera().y}px) scale(${camera().k})` }}
      >
        <For each={ids()}>
          {(id) => (
            <SlideView
              session={session}
              id={id}
              place={place(id)}
              overlay={() => props.overlay(view)}
            />
          )}
        </For>
      </div>
      {props.children(view)}
    </div>
  );
}
