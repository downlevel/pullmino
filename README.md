<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.png">
    <img alt="PullMino" src="assets/logo.png" width="360">
  </picture>
</p>
<p align="center"><b>English</b> · <a href="README.it.md">Italiano</a> · <a href="https://downlevel.github.io/pullmino/">Website</a></p>

> The minibus that takes you back into your projects.

PullMino keeps a memory of every software project: what it does, how it is built, why it is built that way, and where you left off. It is meant for projects developed with AI, where the code grows faster than its owner's understanding of it.

## What's in it

A CLI (`pullmino`) and three Claude Code skills. No API key: the agent writes the text inside the skills, while the CLI gathers the data and applies the changes with the guarantees below.

| Skill | When | What it does |
|---|---|---|
| `/pullmino-bootstrap` | once per project | creates the memory, even for an existing repo, and interviews you about what cannot be inferred |
| `/pullmino-wrap` | at the end of a session | updates the journal, next steps, decisions and fragile areas |
| `/pullmino-tour` | when you come back to a project | re-entry briefing (`--short` for the short version) |

| Command | What it does |
|---|---|
| `pullmino init` | creates the config and the registry entry; `/pullmino-bootstrap` writes the content. Without `--mode` the memory goes in the repo: it warns you if the repo is, or may be, public |
| `pullmino status` | whether the memory is up to date, commits still to cover, protected sections |
| `pullmino check` | checks format, referenced files, stale sections, secrets |
| `pullmino tour` | re-entry briefing built from the memory, without an LLM |
| `pullmino context <wrap\|bootstrap>` | prepares already-filtered data for the agent |
| `pullmino apply` | applies to the memory the operations proposed by the agent |
| `pullmino stamp` | adds hashes to the sections of a memory created before the CLI (`--commit [title]` commits the memory only) |
| `pullmino sessions` | the project's Claude Code session transcripts |
| `pullmino install-skills` | links the skills into `~/.claude/skills` |
| `pullmino install-hooks` | adds Claude Code hooks that flag sessions closed without a wrap (`--remove` takes them out) |
| `pullmino wrap --auto` | catch-up wrap without an interactive session, through `claude -p` |

## Installation

You need Node.js ≥ 22 and [Claude Code](https://claude.com/claude-code) with a Claude account: the writing is done by the skills inside Claude Code sessions. PullMino is not published on npm; install it from the repo.

```bash
git clone https://github.com/downlevel/pullmino.git
cd pullmino
npm install
npm run build
npm link
pullmino install-skills
pullmino install-hooks
```

`install-hooks` is optional but recommended: it adds two hooks to your global Claude Code settings, so that sessions closed without a wrap are flagged. `pullmino install-hooks --remove` takes them out.

The skills show up in new Claude Code sessions. `install-skills` creates symbolic links to the repo folder: if you move it, run the command again.

## Where the memory lives

| Mode | Folder | For |
|---|---|---|
| `public` | `.pullmino/` in the repo, versioned | private repos |
| `private` | `~/.pullmino/vault/<id>/`, outside the repo | public repos |

Six markdown files: `OVERVIEW.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `JOURNAL.md`, `NEXT.md`, `HOTSPOTS.md`. The format is described in [`skills/_shared/FORMAT.md`](skills/_shared/FORMAT.md).

This repo uses `public` mode even though it is public, on purpose: its memory, in [`.pullmino/`](.pullmino/), is written assuming anyone can read it, and it doubles as an example of what a PullMino memory looks like (see D-007 in [`DECISIONS.md`](.pullmino/DECISIONS.md)). For your own public repos, use `private` if you want to keep personal notes in the memory.

## Language

The CLI speaks English. The memory is written in the language set in its `config.yml`: templates, tour briefing and the `CLAUDE.md` section exist in English (`en`) and Italian (`it`); for other languages the agent starts from the English templates and translates them.

New memories use `language` from the global config, `~/.pullmino/config.yml`, or English if it is not set:

```yaml
language: it
```

`pullmino init --language <code>` chooses it for a single project. Section ids and provenance values (`sessione`, `ricostruito`…) are identifiers and stay the same in every language.

## Session cycle

- **Hooks** (`pullmino install-hooks`): when a Claude Code session starts, PullMino records the starting commit; when it ends, if the session left commits that the journal does not record, it marks the session as closed without a wrap. `status`, `tour` and the next session report it.
- **Wrap** (`/pullmino-wrap`): the context separates the session's commits from those made outside it, which go into a separate entry marked `ricostruito` (reconstructed). It suggests clues of possible decisions (dependencies, data schema, deployment, folders added or removed) and the journal months to compact.
- **Catch-up** (`pullmino wrap --auto`): writes a `ricostruito` entry for the commits left out, without asking questions and without touching decisions or protected sections.

## Guarantees

- The memory changes only through `pullmino apply`: every section has an anchor with the hash of the content PullMino wrote. If the hash does not match, the section was edited by hand and is not overwritten without confirmation (`--force`).
- Deletions require `--allow-delete`.
- Recognized secrets are redacted before writing.
- The memory gets its own commit, marked `[pullmino]`, refused if the git author is not configured.

## Development

```bash
npm test
npm run typecheck
```

The original design spec, in Italian, is [`pullmino.md`](pullmino.md).

## Known limits

- PullMino is young (0.1.0). It is developed on Linux; Windows is untested, and the skills rely on symbolic links.
- An overview of all your projects (`fleet`) and a dashboard are planned, not there yet.
- Without the hooks installed, the wrap cannot tell which commits were made in the session: the agent has to work it out.
- A memory created before the CLI existed has no hashes: until you run `pullmino stamp --commit`, manual edits are not protected.

## License

[MIT](LICENSE)
