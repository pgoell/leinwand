# The plan

Status: accepted, 2026-12-25.

A person and agents make slides together: both change the same slide at the same time, and the person can do everything by hand. It replaces [pptxkit](https://github.com/pgoell/pptxkit) and [decks](https://github.com/pgoell/decks), which were built around PowerPoint files. PowerPoint is dropped: a deck leaves as a link or a PDF.

## What it must feel like

1. **The person's hand always wins.** Dragging and typing answer at once and never wait for the server or an agent. Nobody else can write to a text box while someone types in it.
2. **Point and say.** Select anything and write what should change: "shorter", "make these three match".
3. **See the agent work, and take it back in one step.** The person sees where an agent is working. All it did for one request is one undo.
4. **Variants beside the slide.** Ask for three and pick one.
5. **Layouts that rearrange themselves.** Add a fourth card and the other three make room. A master changes every slide. Free placement is always possible.

## Order of work

1. The editor: one person, three slides, by hand.
2. An agent changes the same slides live.
3. **Stop and try it.** The owner edits a real slide by hand for ten minutes. If that does not feel great, the project stops here.
4. Decks are kept in Postgres, with the speed test below.
5. Masters, and layouts that rearrange themselves.
6. Variants, presenting, PDF, sharing.

## Stack

| Part | Choice | Why |
|---|---|---|
| Drawing | HTML elements and SVG | 240 slides of 14 real decks had 23 elements each on average. A browser draws that with ease, and text editing and PDF come with it. |
| Interface | TypeScript, SolidJS | A change redraws only the element it is about |
| Rich text | ProseMirror, in the one text box that is being edited | Mature, and the hardest part to write |
| Edits | `src/deck`: every change is a transaction through `apply` | Two writers on two properties both land, a write over an unseen change is refused, and undo takes back one transaction |
| Server | Bun, open decks in memory, WebSocket | See the measurements |
| Storage | Postgres, written in batches; pictures are files | Saving happens in another process and cannot hold up live edits |
| Agents | MCP and a command line, screenshots from Chromium | The agent sees what the person sees |

Not Rust, WebAssembly or WebGPU: text editing would have to be written from scratch, and they pay off only with far more elements on screen.

There is no CRDT. The server puts transactions in order, and a text box has one writer at a time.

## Speed

Targets, on a deck of 200 slides, to be checked by a test on every change:

| What | Target |
|---|---|
| Dragging an element | 120 frames per second |
| Opening the deck | under 1 second |
| An agent's change on the person's screen | under 0.1 seconds, without the network |

While someone drags, others see the movement live, but only the end position becomes a transaction. The browser keeps an edit until the server says that it is saved.

### Measured

A small Bun 1.4.2 server that takes an edit, saves it and sends it to the others. Three people per deck, one edit in flight 30 times a second per deck, 8 seconds, client and server on one 16-core machine, no conflict check. Time until the others have the edit, 99th percentile:

| Decks at once | Not saved | One SQLite file per deck, one commit per edit | One SQLite file, a batch every 50 ms |
|---:|---:|---:|---:|
| 50 | 0.2 ms | 641 ms | 17 ms |
| 200 | 0.5 ms | 2,940 ms | 31 ms |
| 500 | 0.8 ms | 8,319 ms | 64 ms |

So Bun is fast enough, and saving must be batched and must not run on the thread that sends edits. Postgres has not been measured yet.
