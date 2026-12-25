# leinwand

Slides that a person and agents make together, by hand and live.

[The plan](docs/plan.md) says what it will be and in what order it gets built. Today it is an editor for one person: a made-up deck of three slides that you change by hand.

## Try it

```sh
mise install && mise run install
mise run dev      # http://localhost:4640/
```

The server listens on `127.0.0.1` only. From another machine, forward the port over SSH and open the same address there:

```sh
ssh -L 4640:localhost:4640 <host>
```

`LEINWAND_PORT` picks another port. A reload starts again from the made-up deck: nothing is saved yet.

| Do | How |
|---|---|
| Zoom into a slide, and back | click it; Escape, or "All slides" |
| Pan and zoom | wheel or two fingers; Ctrl and wheel, or pinch |
| Select | click; Shift and click; draw a frame on the empty slide |
| Move | drag; it snaps to edges and centres, Alt turns that off, Shift keeps one axis |
| Resize | the eight handles; Shift keeps the proportions |
| Nudge | arrow keys, with Shift by 10 |
| Type | double-click a text, or select it and type; Escape ends it |
| Bold, italic, lists | Ctrl+B, Ctrl+I, the bar at the selection |
| Fill, colour, size, alignment | the bar at the selection |
| Add a text, a shape, a picture | the bar at the top; a picture can also be pasted |
| Copy, cut, paste, duplicate, delete | Ctrl+C, X, V, D, Delete |
| In front, behind | Ctrl+] and Ctrl+[, with Shift all the way |
| Undo, redo | Ctrl+Z, Ctrl+Shift+Z |

## Setup

Needs [mise](https://mise.jdx.dev).

```sh
mise install      # bun, lefthook, cocogitto, jq
mise run install  # git hooks + dependencies
mise run browser  # the Chromium that the browser tests drive, into .browsers
mise run test
mise run lint     # biome + tsc
mise run speed    # opening and dragging with 200 slides
```

The Claude Code hook in `.claude/settings.json` needs `jq` on `PATH` or in mise's global config (`mise use -g jq`): it reads no project's mise config, so the `jq` above does not serve it.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org); the `commit-msg` hook checks them with cocogitto.

## Licence

MIT, see [LICENSE](LICENSE).
