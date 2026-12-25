import type { JSX } from "solid-js";
import type { Session } from "../../session/index.ts";
import type { View } from "../canvas/index.tsx";
import { Status } from "./status.tsx";

/**
 * What the person sees of the others and of the server, over everything in
 * screen pixels: who is there, the note to an agent and its answer, changes
 * that did not land, and whether the server can be reached.
 */
export function Agents(props: { session: Session; view: View }): JSX.Element {
  return <Status session={props.session} />;
}

/** Where others work, drawn on the open slide in slide pixels: the blocks an agent changed just now, with its name. */
export function AgentMarks(_props: { session: Session; view: View }): JSX.Element {
  return null;
}
