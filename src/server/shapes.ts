import * as z from "zod";
import { apply, type Deck, type Op, type Refusal } from "../deck/index.js";
import type { Content } from "../session/content.ts";

const color = z.string().min(1);
const mark = z.literal(true).optional();
const para = z.object({
  runs: z.array(z.object({ text: z.string(), bold: mark, italic: mark })),
  list: z.enum(["bullet", "number"]).optional(),
});
const content: z.ZodType<Content> = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("text"),
    paras: z.array(para).min(1),
    size: z.number().positive(),
    color,
    align: z.enum(["left", "center", "right"]),
    fill: color.optional(),
  }),
  z.object({ type: z.literal("shape"), shape: z.enum(["rect", "ellipse"]), fill: color }),
  z.object({ type: z.literal("image"), asset: z.string().min(1) }),
]);
const block = z.object({ box: z.object({}, "it needs a box: x, y, w and h"), content });

const blocksOf = (deck: Deck) =>
  new Map(Object.values(deck.slides).flatMap((slide) => Object.entries(slide.blocks)));

/**
 * The refusals for operations that would leave a block which the editor cannot
 * draw. `apply` lets any content through, and one text without paragraphs
 * breaks the page of everybody in the deck.
 */
export function misshapen(deck: Deck, ops: Op[]): Refusal[] {
  const trial = ops.map((op) => ({ ...op, base: deck.version }));
  const tx = { id: "trial", actor: null, base: deck.version, ops: trial, onStale: "skip" as const };
  const before = blocksOf(deck);
  const after = blocksOf(apply(deck, tx).deck);
  return [...after].flatMap(([id, next]) => {
    const old = before.get(id);
    const issue = next === old ? undefined : block.safeParse(next).error?.issues[0];
    if (!issue || (old && !block.safeParse(old).success)) return [];
    const op = ops.find((each) => each.id === id) ?? ops.find(({ t }) => t === "add");
    const message = `blocks ${JSON.stringify(id)}: ${issue.path.join("/")}: ${issue.message}`;
    return op ? [{ op, why: "invalid" as const, message }] : [];
  });
}
