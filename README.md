# leinwand

Slides that a person and agents make together, by hand and live.

Nothing to use yet. [The plan](docs/plan.md) says what it will be and in what order it gets built. Today the repo holds the deck and its edit history.

## Setup

Needs [mise](https://mise.jdx.dev).

```sh
mise install      # bun, lefthook, cocogitto, jq
mise run install  # git hooks + dependencies
mise run test
mise run lint     # biome + tsc
```

The Claude Code hook in `.claude/settings.json` needs `jq` on `PATH` or in mise's global config (`mise use -g jq`): it reads no project's mise config, so the `jq` above does not serve it.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org); the `commit-msg` hook checks them with cocogitto.

## Licence

MIT, see [LICENSE](LICENSE).
