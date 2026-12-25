import type { JSX } from "solid-js";
import type { Session } from "../../session/index.ts";

/**
 * Whether the server can be reached and how many changes wait for it, and the
 * changes that did not land, each with its reason, until the person closes them.
 */
export function Status(_props: { session: Session }): JSX.Element {
  return null;
}
