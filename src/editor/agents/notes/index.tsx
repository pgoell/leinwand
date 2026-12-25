import "./notes.css";
import { createSignal, For, type JSX, Show } from "solid-js";
import type { NoteState } from "../../../live/index.ts";
import type { Session } from "../../../session/index.ts";
import type { View } from "../../canvas/index.tsx";
import { colorOf } from "../others/index.tsx";
import { createField, Field } from "./field.tsx";

const NOTES_SHOWN = 3;

/** How a note stands, in plain words. */
function lineOf(session: Session, note: NoteState) {
  if (note.state === "answered") return note.answer || "Done";
  if (!session.isOnline()) return "The connection is down. This goes on when it is back.";
  const name = note.by?.name ?? "An agent";
  if (note.state === "taken") {
    const isThere = session.people().some(({ actor }) => actor === note.by?.actor);
    return isThere ? `${name} is working on it` : `${name} took it, but has gone quiet`;
  }
  return session.people().some(({ kind }) => kind === "agent")
    ? "Waiting for an agent"
    : "No agent is connected. It will get this when one connects.";
}

/** A long answer scrolls under the wheel, which else moves the slides. */
function scrollIfLong(event: WheelEvent) {
  const text = event.currentTarget as HTMLElement;
  if (!event.ctrlKey && text.scrollHeight > text.clientHeight) event.stopPropagation();
}

function Card(props: { session: Session; note: NoteState; onClose: () => void }) {
  const [isWhole, setWhole] = createSignal(false);
  const { session } = props;
  return (
    <li class="panel note" data-state={props.note.state} classList={{ whole: isWhole() }}>
      <button
        type="button"
        class="note-text"
        aria-expanded={isWhole()}
        title={isWhole() ? undefined : "Show all of it"}
        onClick={() => setWhole((was) => !was)}
        on:wheel={scrollIfLong}
      >
        <strong>{props.note.text}</strong>
        <span class="note-line">
          <Show when={props.note.by}>
            {(by) => <i style={{ background: colorOf(by().actor) }} />}
          </Show>
          {lineOf(session, props.note)}
        </span>
      </button>
      <Show when={props.note.state === "answered" && session.undoesNote(props.note.id)}>
        <button type="button" class="note-undo" title="Take back all of it" onClick={session.undo}>
          Undo
        </button>
      </Show>
      <button type="button" class="note-close" aria-label="Close this note" onClick={props.onClose}>
        ×
      </button>
    </li>
  );
}

/**
 * The person's notes to an agent: the field for a new one at the selection, and
 * the latest ones with their answers in the free strip below the slide.
 */
export function Notes(props: { session: Session; view: View }): JSX.Element {
  const { session } = props;
  const field = createField(session);
  const [closed, setClosed] = createSignal<string[]>([]);
  /** A note that was closed before its answer shows once more with it. */
  const nameOf = ({ id, state }: NoteState) => (state === "answered" ? `${id} answered` : id);
  const open = () => session.notes().filter((note) => !closed().includes(nameOf(note)));
  const shown = () =>
    open()
      .slice(-NOTES_SHOWN)
      .map(({ id }) => id);
  const keepFocus = (event: Event) => event.preventDefault();

  return (
    <>
      <Field session={session} view={props.view} field={field} />
      <div class="chrome notes" onPointerDown={keepFocus} onMouseDown={keepFocus}>
        <ul aria-label="Notes to an agent" role="status">
          <For each={shown()}>
            {(id) => (
              <Show when={open().find((note) => note.id === id)}>
                {(note) => (
                  <Card
                    session={session}
                    note={note()}
                    onClose={() => {
                      const { id, state } = note();
                      setClosed((all) => [...all, nameOf(note())]);
                      if (state === "waiting") session.forget(id);
                    }}
                  />
                )}
              </Show>
            )}
          </For>
        </ul>
        <div class="panel">
          <button
            type="button"
            disabled={session.selection().length === 0}
            title={`Say what should change about what is selected (${field.shortcut})`}
            onClick={field.open}
          >
            Ask an agent
          </button>
        </div>
      </div>
    </>
  );
}
