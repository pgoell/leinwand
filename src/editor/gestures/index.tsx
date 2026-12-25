import { createEffect, createSignal, type JSX, onCleanup, onMount } from "solid-js";
import type { Placed, Session } from "../../session/index.ts";
import type { View } from "../canvas/index.tsx";
import { frameDrag, moveDrag, resizeDrag } from "./drags.ts";
import { createGrip } from "./grip.ts";
import { handleAt, Overlay } from "./overlay.tsx";

const blockAt = (target: EventTarget | null) =>
  (target as Element).closest("[data-block]")?.getAttribute("data-block") ?? null;

/**
 * What the pointer does on the open slide: select, draw a frame, move with
 * snapping, resize. Drawn over the slide in slide pixels.
 */
export function Gestures(props: { session: Session; view: View }): JSX.Element {
  const { session, view } = props;
  let anchor!: HTMLDivElement;
  let slide!: HTMLElement;
  const grip = createGrip(view, () => slide);
  const [hovered, setHovered] = createSignal<string | null>(null);
  const isTypedIn = (id: string | null) => id !== null && id === session.editing()?.id;
  let presses: (string | null)[] = [];

  function pressBlock(event: PointerEvent, id: string) {
    const before = session.selection();
    const wasIn = before.includes(id);
    if (!wasIn) session.select(event.shiftKey ? [...before, id] : [id]);
    grip.take(event, moveDrag(session, view, view.toSlide(event.clientX, event.clientY)), () => {
      if (wasIn) session.select(event.shiftKey ? before.filter((other) => other !== id) : [id]);
    });
  }

  function pressNothing(event: PointerEvent) {
    const before = session.selection();
    const kept = event.shiftKey ? before : [];
    if (!event.shiftKey) session.select([]);
    const start = view.toSlide(event.clientX, event.clientY);
    grip.take(event, frameDrag(session, start, kept, before));
  }

  function down(event: PointerEvent) {
    const target = event.target as Element;
    if (target.closest(".chrome, .slide:not(.open)") || event.button !== 0 || grip.isHeld()) return;
    const id = blockAt(target);
    presses = [...presses.slice(-1), id];
    if (isTypedIn(id)) return;
    const handle = handleAt(target);
    if (handle) {
      const start = view.toSlide(event.clientX, event.clientY);
      grip.take(event, resizeDrag(session, view, start, handle));
    } else if (id !== null) pressBlock(event, id);
    else pressNothing(event);
  }

  function editText(event: MouseEvent) {
    const [first, id] = presses;
    if (!id || first !== id || isTypedIn(id) || event.shiftKey) return;
    const block = session.deck().slides[session.openSlide() ?? ""]?.blocks[id] as Placed;
    if (block.content.type === "text") session.edit(id, { x: event.clientX, y: event.clientY });
  }

  /** The browser moves the focus on a press, which would end the typing. */
  function keepFocus(event: MouseEvent) {
    if (handleAt(event.target as Element)) event.preventDefault();
  }

  onMount(() => {
    slide = anchor.closest<HTMLElement>(".slide") as HTMLElement;
    const viewport = slide.closest<HTMLElement>(".viewport") as HTMLElement;
    const enter = (event: PointerEvent) => setHovered(blockAt(event.target));
    const leave = () => setHovered(null);
    grip.listen();
    viewport.addEventListener("pointerdown", down);
    slide.addEventListener("dblclick", editText);
    slide.addEventListener("mousedown", keepFocus);
    slide.addEventListener("pointerover", enter);
    slide.addEventListener("pointerleave", leave);
    onCleanup(() => {
      viewport.removeEventListener("pointerdown", down);
      slide.removeEventListener("dblclick", editText);
      slide.removeEventListener("mousedown", keepFocus);
      slide.removeEventListener("pointerover", enter);
      slide.removeEventListener("pointerleave", leave);
      slide.style.cursor = "";
    });
  });
  createEffect(() => {
    const cursor = grip.drag()?.cursor ?? "";
    if (slide) slide.style.cursor = cursor;
  });

  return (
    <div ref={anchor}>
      <Overlay
        session={session}
        view={view}
        hovered={hovered()}
        drag={grip.drag}
        trace={grip.trace}
      />
    </div>
  );
}
