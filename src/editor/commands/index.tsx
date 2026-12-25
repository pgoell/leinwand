import type { JSX } from "solid-js";
import type { Session } from "../../session/index.ts";
import type { View } from "../canvas/index.tsx";

/** Puts the selected blocks in front of or behind the others of their slide. */
export function reorder(_session: Session, _where: "front" | "back" | "forward" | "backward") {}

/** A copy of each selected block, a little down and to the right, which becomes the selection. */
export function duplicate(_session: Session) {}

/** Deletes the selected blocks. */
export function remove(_session: Session) {}

/** The keys that work while no text is being typed in, and copy, cut and paste. */
export function installCommands(_session: Session, _view: View) {}

/** The bar at the top: add a text, a shape or a picture, undo, redo, back to all slides. */
export function Toolbar(_props: { session: Session; view: View }): JSX.Element {
  return null;
}
