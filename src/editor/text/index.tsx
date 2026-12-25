import "./text.css";
import { createMemo, createRenderEffect, type JSX, Show } from "solid-js";
import { type Session, slideOf, type TextContent } from "../../session/index.ts";
import { toElements } from "./document.ts";
import { hasMark, type Mark, setMark } from "./paras.ts";
import { fitText, openEditor, Typing } from "./typing.tsx";

export type { Mark } from "./paras.ts";
export { fitText };

/**
 * Bold, italic and lists for the bar: on the marked stretch while a text is
 * being typed in, else on all of every selected text.
 */
export function textMarks(session: Session): {
  isOn(mark: Mark): boolean;
  toggle(mark: Mark): void;
} {
  const [editor] = openEditor(session);
  const texts = () => {
    const deck = session.deck();
    return session.selection().flatMap((id) => {
      const content = deck.slides[slideOf(deck, id) ?? ""]?.blocks[id]?.content;
      return content?.type === "text" ? [{ id, paras: (content as TextContent).paras }] : [];
    });
  };
  const isOnAll = (mark: Mark) => {
    const all = texts();
    return all.length > 0 && all.every(({ paras }) => hasMark(paras, mark));
  };
  return {
    isOn: (mark) => editor()?.isOn(mark) ?? isOnAll(mark),
    toggle(mark) {
      const open = editor();
      if (open) {
        open.toggle(mark);
        return;
      }
      const on = !isOnAll(mark);
      session.commit(
        texts().map(({ id, paras }) => ({
          t: "set",
          id,
          path: "content/paras",
          value: setMark(paras, mark, on),
        })),
      );
      fitText(
        session,
        texts().map(({ id }) => id),
      );
    },
  };
}

/** The text of one block. It looks the same whether or not it is being typed in. */
export function Text(props: { session: Session; id: string; content: TextContent }): JSX.Element {
  const isTyping = createMemo(() => props.session.editing()?.id === props.id);
  const style = (): JSX.CSSProperties => ({
    "font-size": `${props.content.size}px`,
    color: props.content.color,
    "text-align": props.content.align,
  });
  /** The marker of a line that does not start at the left goes with the line. */
  const isInset = () => props.content.align !== "left";
  const still = () => {
    const element = (
      <div class="text" classList={{ inset: isInset() }} style={style()} />
    ) as HTMLDivElement;
    const paras = createMemo(() => props.content.paras);
    createRenderEffect(() => element.replaceChildren(toElements(paras())));
    return element;
  };
  return (
    <Show when={isTyping()} fallback={still()}>
      <Typing
        session={props.session}
        id={props.id}
        content={props.content}
        inset={isInset()}
        style={style()}
      />
    </Show>
  );
}
