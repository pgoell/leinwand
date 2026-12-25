import "./toolbar.css";
import { type JSX, Show } from "solid-js";
import type { Session } from "../../session/index.ts";
import type { View } from "../canvas/index.tsx";
import { addPicture, addShape, addText, PICTURE_TYPES, pictureFailed } from "./add.ts";

const isMac = /Mac|iP/.test(navigator.platform);

const ICONS = {
  text: "M4.5 6V4.5h11V6M10 4.5v11M8 15.5h4",
  rectangle: "M4.5 5h11a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z",
  ellipse: "M10 3.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z",
  picture:
    "M4.5 4h11a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM3.5 13.5l3.6-3.6 3.6 3.6 2.1-2.1 3.7 3.4M13 6.9a.9.9 0 1 1 0 1.8.9.9 0 0 1 0-1.8z",
  undo: "M7 4.5 3.5 8 7 11.5M3.5 8H12a4 4 0 0 1 0 8H8.5",
  redo: "M13 4.5 16.5 8 13 11.5M16.5 8H8a4 4 0 0 0 0 8h3.5",
  slides:
    "M3.5 4.5h5.4v4.4H3.5zM11.1 4.5h5.4v4.4h-5.4zM3.5 11.1h5.4v4.4H3.5zM11.1 11.1h5.4v4.4h-5.4z",
};

function Button(props: {
  label: string;
  shortcut?: string;
  icon: keyof typeof ICONS;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.shortcut ? `${props.label} (${props.shortcut})` : props.label}
      disabled={props.disabled}
      onClick={() => props.onPress()}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <path d={ICONS[props.icon]} />
      </svg>
    </button>
  );
}

/** The bar at the top: add a text, a shape or a picture, undo, redo, back to all slides. */
export function Toolbar(props: { session: Session; view: View }): JSX.Element {
  const { session } = props;
  const isClosed = () => session.openSlide() === null;
  const keepFocus = (event: Event) => event.preventDefault();
  let chooser: HTMLInputElement | undefined;

  function choose(input: HTMLInputElement) {
    const file = input.files?.[0];
    input.value = "";
    if (file) addPicture(session, file);
  }

  return (
    <div
      class="chrome panel toolbar"
      role="toolbar"
      aria-label="Slide tools"
      onPointerDown={keepFocus}
      onMouseDown={keepFocus}
    >
      <Show when={!isClosed()}>
        <Button
          label="All slides"
          shortcut="Esc"
          icon="slides"
          onPress={() => session.open(null)}
        />
        <span class="divider" />
      </Show>
      <Button label="Add text" icon="text" disabled={isClosed()} onPress={() => addText(session)} />
      <Button
        label="Add rectangle"
        icon="rectangle"
        disabled={isClosed()}
        onPress={() => addShape(session, "rect")}
      />
      <Button
        label="Add ellipse"
        icon="ellipse"
        disabled={isClosed()}
        onPress={() => addShape(session, "ellipse")}
      />
      <Button
        label="Add picture"
        icon="picture"
        disabled={isClosed()}
        onPress={() => chooser?.click()}
      />
      <input
        ref={chooser}
        type="file"
        accept={PICTURE_TYPES.join(",")}
        hidden
        onChange={(event) => choose(event.currentTarget)}
      />
      <span class="divider" />
      <Button
        label="Undo"
        shortcut={isMac ? "⌘Z" : "Ctrl+Z"}
        icon="undo"
        disabled={!session.canUndo()}
        onPress={session.undo}
      />
      <Button
        label="Redo"
        shortcut={isMac ? "⇧⌘Z" : "Ctrl+Shift+Z"}
        icon="redo"
        disabled={!session.canRedo()}
        onPress={session.redo}
      />
      <Show when={pictureFailed()}>
        <span class="panel trouble" role="alert">
          That picture could not be added.
        </span>
      </Show>
    </div>
  );
}
