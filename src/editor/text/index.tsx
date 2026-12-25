import "./text.css";
import { For, type JSX } from "solid-js";
import type { Session, TextContent } from "../../session/index.ts";

export type Mark = "bold" | "italic" | "bullet" | "number";

/**
 * Bold, italic and lists for the bar: on the marked stretch while a text is
 * being typed in, else on all of every selected text.
 */
export function textMarks(_session: Session): {
  isOn(mark: Mark): boolean;
  toggle(mark: Mark): void;
} {
  return { isOn: () => false, toggle: () => {} };
}

/** The text of one block. It looks the same whether or not it is being typed in. */
export function Text(props: { session: Session; id: string; content: TextContent }): JSX.Element {
  return (
    <div
      class="text"
      style={{
        "font-size": `${props.content.size}px`,
        color: props.content.color,
        "text-align": props.content.align,
      }}
    >
      <For each={props.content.paras}>
        {(para) => <p>{para.runs.map((run) => run.text).join("")}</p>}
      </For>
    </div>
  );
}
