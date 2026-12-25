import { render } from "solid-js/web";
import { parseDeck } from "../deck/index.js";
import { createSession } from "../session/index.ts";
import { Bar } from "./bar/index.tsx";
import { Canvas } from "./canvas/index.tsx";
import { installCommands, Toolbar } from "./commands/index.tsx";
import { Gestures } from "./gestures/index.tsx";

const response = await fetch(`/deck${location.search}`);
const session = createSession(parseDeck(await response.json()));

Object.assign(window, { leinwand: session });

render(
  () => (
    <Canvas session={session} overlay={(view) => <Gestures session={session} view={view} />}>
      {(view) => {
        installCommands(session, view);
        return (
          <>
            <Toolbar session={session} view={view} />
            <Bar session={session} view={view} />
          </>
        );
      }}
    </Canvas>
  ),
  document.body,
);

requestAnimationFrame(() => setTimeout(() => performance.mark("leinwand:painted")));
