import type { JSX } from "solid-js";
import type { Session } from "../../session/index.ts";
import type { View } from "../canvas/index.tsx";
import { Notes } from "./notes/index.tsx";
import { People } from "./others/index.tsx";
import { Status } from "./status.tsx";

export { AgentMarks } from "./others/index.tsx";

/**
 * What the person sees of the others and of the server, over everything in
 * screen pixels: who is there, the note to an agent and its answer, changes
 * that did not land, and whether the server can be reached.
 */
export function Agents(props: { session: Session; view: View }): JSX.Element {
  return (
    <>
      <People session={props.session} />
      <Notes session={props.session} view={props.view} />
      <Status session={props.session} />
    </>
  );
}
