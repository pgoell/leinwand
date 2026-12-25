import { render } from "solid-js/web";
import { parseDeck } from "../deck/index.js";
import { socketLink } from "../live/index.ts";
import { createSession, freshId } from "../session/index.ts";
import { AgentMarks, Agents } from "./agents/index.tsx";
import { Bar } from "./bar/index.tsx";
import { Canvas } from "./canvas/index.tsx";
import { installCommands, Toolbar } from "./commands/index.tsx";
import { Gestures } from "./gestures/index.tsx";

const response = await fetch(`/deck${location.search}`);
const deck = parseDeck(await response.json());
const live = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/live?deck=${deck.id}`;
const asked = new URLSearchParams(location.search);
const isViewer = asked.has("view");
const session = createSession(deck, {
  link: socketLink(live),
  ...(isViewer && { who: { actor: `viewer-${freshId()}`, name: "Viewer", kind: "viewer" } }),
});

Object.assign(window, { leinwand: session });

/** The slides alone, for the server's camera: `?view&slide=s2` shows one slide and nothing to edit with. */
if (isViewer) {
  session.open(asked.get("slide"));
  render(
    () => (
      <Canvas session={session} overlay={() => null}>
        {() => null}
      </Canvas>
    ),
    document.body,
  );
} else {
  render(
    () => (
      <Canvas
        session={session}
        overlay={(view) => (
          <>
            <AgentMarks session={session} view={view} />
            <Gestures session={session} view={view} />
          </>
        )}
      >
        {(view) => {
          installCommands(session, view);
          return (
            <>
              <Toolbar session={session} view={view} />
              <Bar session={session} view={view} />
              <Agents session={session} view={view} />
            </>
          );
        }}
      </Canvas>
    ),
    document.body,
  );
}

requestAnimationFrame(() => setTimeout(() => performance.mark("leinwand:painted")));
