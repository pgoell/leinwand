import type { Who } from "../live/index.ts";
import { isPlaced } from "../session/content.ts";
import { shoot } from "./camera.ts";
import type { Decks, Live } from "./decks.ts";
import { misshapen } from "./shapes.ts";

const LONGEST_WAIT_S = 50;

const refusal = (status: number, error: string) => Response.json({ error }, { status });

function whoOf(from: { actor?: unknown; name?: unknown }): Who | undefined {
  if (typeof from.actor !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(from.actor)) return undefined;
  const name = typeof from.name === "string" && from.name ? from.name.slice(0, 40) : "An agent";
  return { actor: from.actor, name, kind: "agent" };
}

/** The note with what the person pointed at, so that the agent need not ask for it. */
function withBlocks(
  live: Live,
  note: { id: string; text: string; slide: string; blocks: string[] },
) {
  const deck = live.room.deck();
  const slide = deck.slides[note.slide];
  return {
    id: note.id,
    text: note.text,
    deck: live.id,
    version: deck.version,
    slide: note.slide,
    blocks: note.blocks.flatMap((id) => {
      const block = slide?.blocks[id];
      return isPlaced(block) ? [{ id, box: block.box, content: block.content }] : [];
    }),
  };
}

/** @param gone fires when the agent has hung up: a note given to it then would be lost */
async function nextNote(live: Live, who: Who, seconds: number, gone: AbortSignal) {
  const until = Date.now() + Math.min(Math.max(seconds, 0), LONGEST_WAIT_S) * 1000;
  while (!gone.aborted) {
    const note = live.room.take(who);
    if (note) return note;
    const left = until - Date.now();
    if (left <= 0) return undefined;
    await new Promise<void>((resolve) => {
      const wake = () => {
        clearTimeout(timer);
        live.waiters.delete(wake);
        gone.removeEventListener("abort", wake);
        resolve();
      };
      const timer = setTimeout(wake, left);
      live.waiters.add(wake);
      gone.addEventListener("abort", wake);
    });
  }
}

/** What an agent sent, from the address and the body: not checked yet. */
// biome-ignore lint/suspicious/noExplicitAny: every route checks the fields it reads
type Ask = Record<string, any>;
type Route = (live: Live, ask: Ask, decks: Decks, request: Request) => Response | Promise<Response>;

const noSlide = (ask: Ask) => refusal(404, `There is no slide ${JSON.stringify(ask.slide)}`);

/** Runs a route for an agent that has said who it is, and shows the person that it is there. */
const asAgent =
  (
    run: (
      live: Live,
      ask: Ask,
      who: Who,
      decks: Decks,
      gone: AbortSignal,
    ) => Response | Promise<Response>,
  ): Route =>
  (live, ask, decks, request) => {
    const who = whoOf(ask);
    if (!who) return refusal(400, "Say who you are: actor (letters, digits, - and _) and name");
    decks.seen(live, who);
    return run(live, ask, who, decks, request.signal);
  };

const notesOf = (live: Live) => ({
  back: [],
  all: [{ type: "notes" as const, notes: live.room.notes() }],
});

const ROUTES: Record<string, Route> = {
  "GET deck": (live) => Response.json(live.room.deck()),
  "GET slide"(live, ask) {
    const deck = live.room.deck();
    const slide = deck.slides[ask.slide];
    if (!slide) return noSlide(ask);
    return Response.json({ deck: live.id, version: deck.version, id: ask.slide, slide });
  },
  async "GET png"(live, ask, _decks, request) {
    const deck = live.room.deck();
    if (!deck.slides[ask.slide]) return noSlide(ask);
    const { origin } = new URL(request.url);
    const version = Number(ask.version ?? deck.version);
    if (!(version <= deck.version)) return refusal(400, `The deck has version ${deck.version}`);
    try {
      const png = await shoot(origin, live.id, ask.slide, version);
      return new Response(png, { headers: { "content-type": "image/png" } });
    } catch (error) {
      return refusal(500, `No picture: ${(error as Error).message}`);
    }
  },
  "POST change": asAgent((live, ask, who, decks) => {
    if (!Array.isArray(ask.ops)) return refusal(400, "ops must be a list of operations");
    const wrong = misshapen(live.room.deck(), ask.ops);
    if (wrong.length > 0) return Response.json({ refused: wrong });
    const { entry, refused } = live.room.submit({
      id: crypto.randomUUID(),
      actor: who.actor,
      base: ask.base,
      ops: ask.ops,
      onStale: "refuse",
      ...(typeof ask.note === "string" && { note: ask.note }),
    });
    decks.say(live, { back: [], all: entry ? [{ type: "entry", entry }] : [] });
    return Response.json({ version: entry?.version, refused });
  }),
  "POST notes": asAgent(async (live, ask, who, decks, gone) => {
    const note = await nextNote(live, who, Number(ask.wait ?? 25), gone);
    if (note) decks.say(live, notesOf(live));
    return Response.json({ note: note ? withBlocks(live, note) : null });
  }),
  "POST answer": asAgent((live, ask, who, decks) => {
    const note = live.room.answer(String(ask.note), who, String(ask.text ?? ""));
    if (!note) return refusal(404, `There is no note ${JSON.stringify(ask.note)}`);
    decks.say(live, notesOf(live));
    return Response.json({ ok: true });
  }),
};

/**
 * What an agent can ask of the server, under `/agent/`. The MCP server and the
 * command line in `src/agent` are both thin callers of this.
 *
 * - `GET deck?deck=` the whole deck
 * - `GET slide?deck=&slide=` one slide, with the deck's version
 * - `POST change` `{ deck, actor, name, base, ops, note? }` gives `{ version?, refused }`
 * - `GET png?deck=&slide=&version=` a picture of one slide
 * - `POST notes` `{ deck, actor, name, wait }` takes the next note of a person, or gives `{ note: null }` after `wait` seconds
 * - `POST answer` `{ deck, actor, name, note, text }` tells the person what was done
 */
export async function answerAgent(request: Request, url: URL, decks: Decks) {
  const route = ROUTES[`${request.method} ${url.pathname.slice("/agent/".length)}`];
  if (!route) return refusal(404, "Not a thing an agent can ask");
  const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
  const ask: Ask = { ...Object.fromEntries(url.searchParams), ...body };
  const live = await decks.get(String(ask.deck ?? "sample"));
  if (!live) return refusal(404, `There is no deck ${JSON.stringify(ask.deck)}`);
  return route(live, ask, decks, request);
}
