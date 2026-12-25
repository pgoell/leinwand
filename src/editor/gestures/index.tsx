import type { JSX } from "solid-js";
import type { Session } from "../../session/index.ts";
import type { View } from "../canvas/index.tsx";

/**
 * What the pointer does on the open slide: select, draw a frame, move with
 * snapping, resize. Drawn over the slide in slide pixels.
 */
export function Gestures(_props: { session: Session; view: View }): JSX.Element {
  return null;
}
