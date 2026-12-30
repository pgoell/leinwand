# leinwand: project instructions

Slides that a person and agents make together, by hand and live

## Layout

[docs/plan.md](../docs/plan.md) holds what it must feel like, the order of work and the stack. Read it before you add a module or a dependency.

- `src/deck/`: the deck, and the one way to change it: `apply`. `diff`, `undo` and the rules for conflicts and locks live here. It came from pptxkit at `38de120`, in JavaScript with JSDoc types. It runs in the browser and on the server, so it imports nothing from either.
- `src/session/`: one person's open deck in the browser. It is the only caller of `apply` there: `commit`, `undo`, `redo`, and what the person looks at (open slide, selection, the text being typed in). It also says what a block's content looks like (text, shape, picture).
- `src/editor/`: the interface, in SolidJS. `canvas/` draws the slides and holds the camera, `gestures/` is the pointer on the open slide (select, move, snap, resize), `text/` is typing with ProseMirror, `bar/` is the bar at the selection, `commands/` is keys, clipboard, adding things and the top toolbar.
- `src/server/`: the Bun server. It builds the editor, serves it on `127.0.0.1` and keeps uploaded pictures.
- `src/sample/`: the made-up deck that the app and the tests start with.
- `tests/`: vitest. `tests/browser/` drives the running app in a Chromium of the project's own (`.browsers/`), with real mouse and key events. `tests/speed/` measures a deck of 200 slides.

## Commands

mise owns every command. `mise tasks` lists them.

```sh
mise run dev            # the app at http://localhost:4640/
mise run browser        # once: the Chromium for the browser tests
mise run test           # vitest, the browser tests included
mise run speed          # opening and dragging with 200 slides
mise run lint           # biome check, tsc --noEmit
mise run fmt            # biome format
mise run check-commits  # cocogitto on unpushed commits
```

## Structure

- Build deep modules: a small interface over much hidden work. No pass-through wrappers, barrel files or `utils` grab bags.
- A module exports its public names from one entry file. Other modules import those names and reach no deeper.
- At most about 7 entries per folder; above that, group by concept into a subfolder with one entry point. `scripts/check-fan-out` enforces it, with `.fan-out-baseline` for accepted overages and `.fan-out-excludes` for folders that are lists by design.
- No file passes 5000 tokens (bytes/4); `scripts/check-file-size` enforces it. A Claude Code hook in `.claude/settings.json` runs both checks on each edit.

## Comments and pull requests

- Names and structure explain the code. A comment says only what the code cannot: a limit from outside it (a spec, a hardware or library quirk) or a reason that would surprise a reader. No comment restates the code, narrates the change or tells its history.
- `scripts/check-comments` fails on a comment a change adds, on commit, push and in CI. It lets through license headers, tool directives (`noqa`, `biome-ignore`, `NOLINT` ...), doc comments (`/**`, `///`, `//!`), a Rust `SAFETY:` comment and a comment that links the spec, issue or vendor doc it follows. Turn a "do not change" comment into a type, lint rule or test instead. Generated or vendored code goes in `.comments-excludes`. In Claude Code, `/pstack:no-comments` (the pstack plugin) reviews a diff by the same rule.
- The pull request explains the change. Under "Changes" in its body, show each change that needs explaining as a short excerpt of the code, say why it looks that way, and link the docs, spec or issue it follows.

## Conventions

- Conventional Commits (`feat:`, `fix:`, `chore:` ...). The `commit-msg` hook rejects anything else.
- Default branch is `master`. With branch protection applied (`mise run repo:apply-settings`), changes land through PRs that pass Lint, Test, Commits, Review and Security.
- Before a commit that changes behaviour, run the `verify` skill (`.claude/skills/verify/SKILL.md`) and put what it shows under Testing in the pull request.
- An issue says what shows it is finished under "Done when" (`.github/ISSUE_TEMPLATE/task.md`), also when you open it with `gh`. A pull request's body shows the command and output that prove it, says what no check covers, and lists what the change decided that the issue did not.
- Review and Security are Claude reviews in CI. They follow `REVIEW.md`; answer every Important thread before the merge. A PR that touches a path in `.github/CODEOWNERS` also needs a code owner's review.
- Every `uses:` in a workflow names a full commit SHA, with the version as a comment. The repo refuses an action on a tag, and any action whose owner is not in `.github/selected-actions.json`. Dependabot updates the SHAs.
- Update from the Copier template with `uvx copier update`.
- The repo is public. Tests, fixtures, screenshots and issues use made-up decks only. Never commit a real deck, a slide or text from one, or a client name.
