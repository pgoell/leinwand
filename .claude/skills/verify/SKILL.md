---
name: verify
description: Run a change in the real leinwand and keep evidence that it works. Use before every commit that changes behaviour and before opening a pull request.
---

# Verify a change

Passing tests are not this. To verify is to run what you changed the way its user will, and to keep what you saw.

## Launch

```sh
mise run browser                       # once: the Chromium the drive uses, into .browsers
LEINWAND_PORT=4649 LEINWAND_DATA=$(mktemp -d) mise run dev &
```

It is up when it prints `leinwand is up at http://localhost:4649/`. The deck is the made-up one from `src/sample`; the server binds `127.0.0.1` only. A reload of the page shows the code as it is on disk, so there is no need to start it again after an edit.

## Doctor

```sh
curl -fsS http://localhost:4649/deck | jq -r .title    # Tidewater Kayak Club
```

Anything else, or no answer: the port is not ours or the server is down. Launch again on a free port.

## Drive

```sh
mise run verify:drive http://localhost:4649/
```

It drives the flows that must always work, in the project's own headless Chromium, with real mouse and key events, and prints one line each:

- open a slide: a click on the second slide zooms into it
- select: a click on the title selects it
- move: a drag moves it, and the deck has the new place
- undo the move: Ctrl+Z puts it back
- type: a double-click opens the title, typing lands in it, Escape ends it
- undo the typing: Ctrl+Z takes the whole stretch back

For the flow your change touches, write a few lines of Playwright against the same address in the same way (real `page.mouse` and `page.keyboard`, a screenshot at the end), and look at the screenshot. `window.leinwand.deck()` in the page is the deck. Never use the shared Chrome on port 9222.

## Evidence

The lines the drive printed, and the screenshots it wrote to `.verify/` (one per flow; the folder is ignored by git). Look at the screenshots before you call it done. The lines go under Testing in the pull request.

## Cleanup

```sh
kill %1        # or: fuser -k 4649/tcp
```

Delete the folder `LEINWAND_DATA` pointed at. Keep `.verify/` until the pull request is open.

## Rules

- Drive the flow your change touches, and the flows that must always work.
- When a check still fails after three attempts at a fix, stop and ask a person. Say what you tried.
- Never make a check pass by skipping it, running it again or adding a sleep. Fix the cause of a flaky check, or delete the check and write down why.
