# leinwand

Slides that a person and agents make together, by hand and live.

[The plan](docs/plan.md) says what it will be and in what order it gets built. Today it is an editor that a person uses by hand, and that an agent of their own (Claude Code, Codex, Antigravity) changes at the same time through MCP or a command line.

## Try it

```sh
mise install && mise run install
mise run dev      # http://localhost:4640/
```

The server listens on `127.0.0.1` only. From another machine, forward the port over SSH and open the same address there:

```sh
ssh -L 4640:localhost:4640 <host>
```

`LEINWAND_PORT` picks another port. The deck is kept: the server holds it, sends every change to every window that has it open, and writes it to `.data/decks/` when it changes. `/?deck=NAME` opens another deck, and one that is new starts as the made-up deck of three slides. While the server cannot be reached, editing goes on, and what waited is sent when it is back.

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
| Tell an agent what to change | select something, Ctrl+Enter or "Ask an agent", write, Enter; Ctrl+Z takes back all it did |

## Connect an agent

Start leinwand and open the deck in the browser once: that is how a deck begins. Then give an agent the MCP server `bun src/agent/mcp.ts`. The commands below set it up for one run and leave the agent's own config alone. Run them in this folder. In each, `$PWD/src/agent/mcp.ts` is the full path of the server.

| Setting | What it is | Without it |
|---|---|---|
| `LEINWAND_URL` | where leinwand runs | `http://localhost:4640` |
| `LEINWAND_DECK` | the deck, as in `/?deck=NAME` | `sample` |
| `LEINWAND_AGENT` | the name that people see | `Agent` |

```sh
ASK='I am writing you notes in leinwand. Wait for a note, do what it asks, look at the picture, answer it, and wait for the next one.'
```

**Claude Code** (tried with 2.1.358):

```sh
claude -p "$ASK" --strict-mcp-config --allowedTools "mcp__leinwand__*" --mcp-config '{"mcpServers":{"leinwand":{
  "command":"bun","args":["'$PWD'/src/agent/mcp.ts"],"env":{"LEINWAND_AGENT":"Claude"}}}}'
```

**Codex** (tried with 0.177.3). `codex exec` rejects whatever needs an approval, so the last setting approves these tools:

```sh
codex exec -s read-only \
  -c 'mcp_servers.leinwand.command="bun"' \
  -c "mcp_servers.leinwand.args=[\"$PWD/src/agent/mcp.ts\"]" \
  -c 'mcp_servers.leinwand.env={LEINWAND_AGENT="Codex"}' \
  -c 'mcp_servers.leinwand.default_tools_approval_mode="approve"' \
  "$ASK"
```

**Antigravity** (tried with 1.6.4) has no flag for an MCP server. It reads `.agents/mcp_config.json` in the folder it starts in, so make a folder for it with this file, and write out the full path:

```json
{ "mcpServers": { "leinwand": {
  "command": "bun", "args": ["/full/path/to/leinwand/src/agent/mcp.ts"], "env": { "LEINWAND_AGENT": "Antigravity" } } } }
```

```sh
agy -p "$ASK" --settings '{"permissions":{"allow":["mcp(leinwand/*)"]}}'
```

| Tool | What it does |
|---|---|
| `read_deck` | the slides in order, each block with its id, place and text, and the version; `full` for all of it as JSON |
| `read_slide` | one slide in full |
| `change` | sets, adds and deletes, all or nothing; refused where a person is typing or has changed something the agent has not seen |
| `picture` | a PNG of one slide with the latest change in it; needs `mise run browser` once |
| `wait_for_note` | the next note of a person, or "No note yet" after 45 seconds (Codex ends a tool call after 60) |
| `answer_note` | tells the person what was done |

All that an agent does for one note is one step of undo for the person who wrote it.

The same tools work on the command line, with the same settings from the environment. Calls with the same `LEINWAND_AGENT` count as one writer, so give each of several agents a name of its own.

```sh
bun src/agent/cli.ts --help          # the tools
bun src/agent/cli.ts change --help   # one tool, with the form of an operation
bun src/agent/cli.ts read_deck
bun src/agent/cli.ts change --base 0 --ops '[{"t":"set","id":"s2b1","path":"content/size","value":48}]'
bun src/agent/cli.ts picture --slide s2 --out s2.png
```

`bun tests/speed/agent.ts` measures the time from a call of `change` over MCP until the change is on screen.

## Setup

Needs [mise](https://mise.jdx.dev).

```sh
mise install      # bun, lefthook, cocogitto, jq
mise run install  # git hooks + dependencies
mise run browser  # the Chromium that the browser tests drive, into .browsers
mise run test
mise run lint     # biome + tsc
mise run speed    # opening and dragging with 200 slides
mise run speed:agent  # from an agent's call to the change on screen
```

The Claude Code hook in `.claude/settings.json` needs `jq` on `PATH` or in mise's global config (`mise use -g jq`): it reads no project's mise config, so the `jq` above does not serve it.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org); the `commit-msg` hook checks them with cocogitto.

## Licence

MIT, see [LICENSE](LICENSE).
