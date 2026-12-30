import { createMemo, For, type JSX, Match, Show, Switch } from "solid-js";
import {
  blockIds,
  type ImageContent,
  type Placed,
  type Session,
  type TextContent,
} from "../../session/index.ts";
import { Text } from "../text/index.tsx";

const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id, index) => id === b[index]);

function BlockView(props: { session: Session; slideId: string; id: string; rank: number }) {
  const block = createMemo(
    () => props.session.deck().slides[props.slideId]?.blocks[props.id] as Placed,
  );
  const box = () => props.session.preview[props.id] ?? block().box;
  const content = createMemo(() => block().content);
  return (
    <div
      class="block"
      data-block={props.id}
      data-type={content().type}
      classList={{ ellipse: (content() as { shape?: string }).shape === "ellipse" }}
      style={{
        transform: `translate(${box().x}px, ${box().y}px)`,
        width: `${box().w}px`,
        height: `${box().h}px`,
        "z-index": props.rank,
        background: (content() as { fill?: string }).fill,
      }}
    >
      <Switch>
        <Match when={content().type === "text"}>
          <Text session={props.session} id={props.id} content={content() as TextContent} />
        </Match>
        <Match when={content().type === "image"}>
          <img src={`/assets/${(content() as ImageContent).asset}`} alt="" draggable={false} />
        </Match>
      </Switch>
    </div>
  );
}

/** One slide in the world. `overlay` is drawn over the open slide, and nothing clips it. */
export function SlideView(props: {
  session: Session;
  id: string;
  place: { x: number; y: number; w: number; h: number };
  overlay: () => JSX.Element;
}) {
  const slide = createMemo(() => props.session.deck().slides[props.id]);
  const front = createMemo(() => {
    const current = slide();
    return current ? blockIds(current) : [];
  });
  const stable = createMemo(() => [...front()].sort(), undefined, { equals: sameList });
  const isOpen = () => props.session.openSlide() === props.id;
  return (
    <div
      class="slide"
      data-slide={props.id}
      classList={{ open: isOpen() }}
      style={{
        transform: `translate(${props.place.x}px, ${props.place.y}px)`,
        width: `${props.place.w}px`,
        height: `${props.place.h}px`,
      }}
      onClick={() => !isOpen() && props.session.open(props.id)}
    >
      <div class="slide-content">
        <For each={stable()}>
          {(id) => (
            <BlockView
              session={props.session}
              slideId={props.id}
              id={id}
              rank={front().indexOf(id)}
            />
          )}
        </For>
      </div>
      <Show when={isOpen()}>{props.overlay()}</Show>
    </div>
  );
}
