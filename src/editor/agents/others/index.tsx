import "./others.css";
import { createEffect, createMemo, createSignal, For, type JSX, onCleanup, Show } from "solid-js";
import type { Presence } from "../../../live/index.ts";
import type { Session, Touch } from "../../../session/index.ts";
import type { View } from "../../canvas/index.tsx";

const COLORS = ["#c2410c", "#7c3aed", "#0f766e", "#a21caf", "#8a5a00", "#3f7a1c"];
const CHIPS_SHOWN = 4;
const MARK_MS = 4000;

/** The colour of someone else, the same wherever they show. None is the blue of the person's own selection. */
export function colorOf(actor: string) {
  let hash = 0;
  for (const letter of actor) hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  return COLORS[hash % COLORS.length];
}

function about({ kind, holds }: Presence) {
  if (kind === "agent") return "An agent, connected to this deck";
  return holds.length > 0
    ? "In another window, typing or moving something now"
    : "In another window";
}

/** The others in this deck, each a small chip in the corner at the top. */
export function People(props: { session: Session }): JSX.Element {
  const people = () => props.session.people();
  return (
    <Show when={people().length > 0}>
      <ul class="chrome people" aria-label="Who else is here">
        <For each={people().slice(0, CHIPS_SHOWN)}>
          {(one) => (
            <li class="panel" data-kind={one.kind} title={about(one)}>
              <i style={{ background: colorOf(one.actor) }} />
              <span>{one.name}</span>
            </li>
          )}
        </For>
        <Show when={people().length > CHIPS_SHOWN}>
          <li class="panel">+{people().length - CHIPS_SHOWN}</li>
        </Show>
      </ul>
    </Show>
  );
}

/**
 * Where others work, drawn on the open slide in slide pixels: the blocks they
 * changed just now, and the blocks they are typing in or moving, each with a name.
 */
export function AgentMarks(props: { session: Session; view: View }): JSX.Element {
  const { session, view } = props;
  const [faded, setFaded] = createSignal(0);
  const fresh = createMemo(() => {
    const latest = new Map<string, Touch>();
    for (const touch of session.touched()) if (touch.at > faded()) latest.set(touch.block, touch);
    return [...latest.values()];
  });
  createEffect(() => {
    const last = session.touched().at(-1);
    if (!last) return;
    const timer = setTimeout(() => setFaded(last.at), last.at + MARK_MS - Date.now());
    onCleanup(() => clearTimeout(timer));
  });

  const boxOf = (id: string) =>
    session.preview[id] ?? session.deck().slides[session.openSlide() ?? ""]?.blocks[id]?.box;
  const nameOf = (actor: string) =>
    session.people().find((one) => one.actor === actor)?.name ?? "Someone";

  const held = createMemo(() =>
    session.people().flatMap((one) => one.holds.map((block) => ({ block, ...one }))),
  );

  return (
    <>
      <For each={held()}>
        {(hold) => (
          <Show when={boxOf(hold.block)}>
            {(box) => (
              <div
                class="mark held"
                data-held={hold.block}
                style={{
                  "--mark": colorOf(hold.actor),
                  "--px": `${1 / view.scale()}px`,
                  transform: `translate(${box().x}px, ${box().y}px)`,
                  width: `${box().w}px`,
                  height: `${box().h}px`,
                }}
              >
                <span>{hold.name}</span>
              </div>
            )}
          </Show>
        )}
      </For>
      <For each={fresh()}>
        {(touch) => (
          <Show when={boxOf(touch.block)}>
            {(box) => (
              <div
                class="mark"
                data-mark={touch.block}
                style={{
                  "--mark": colorOf(touch.actor),
                  "--px": `${1 / view.scale()}px`,
                  transform: `translate(${box().x}px, ${box().y}px)`,
                  width: `${box().w}px`,
                  height: `${box().h}px`,
                  "animation-duration": `${MARK_MS}ms`,
                  "animation-delay": `${touch.at - Date.now()}ms`,
                }}
              >
                <span>{nameOf(touch.actor)}</span>
              </div>
            )}
          </Show>
        )}
      </For>
    </>
  );
}
