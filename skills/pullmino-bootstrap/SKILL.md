---
name: pullmino-bootstrap
description: Creates the first PullMino memory of a project, even an existing one - analyzes code and git history, reconstructs overview, architecture, decisions, journal and fragile areas, then interviews the user about what cannot be inferred. Use it when the user wants to "initialize PullMino", "create the project memory", "apply PullMino to this repo", "document an existing project so I can find my way back", "inizializzare PullMino", "creare la memoria del progetto", or types /pullmino-bootstrap.
---

# pullmino-bootstrap — a project's first memory

Build the memory of a project so that its owner can understand it and pick it up again after months **without opening the code**. The project can be new or have existed for a long time.

You run the work in the main conversation: it needs a dialogue with the user.

## First of all

1. Read `~/.claude/skills/pullmino-bootstrap/FORMAT.md` in full: format, rules and operation syntax.
2. Run `pullmino context bootstrap` from the repo folder. It gathers in one go: manifests and documents found, structure by folder, largest and most changed files, commit history, TODOs in the code, unmerged branches, uncommitted work, available session transcripts.
   - If the folder is not a git repo, tell the user and stop.
   - If the memory **already exists**, do not regenerate it: say so and suggest `/pullmino-wrap` (to update it) or `/pullmino-tour` (to read it).

## Step 1 — Setup

Work out on your own what you can, then ask for confirmation with a single `AskUserQuestion` call:

- **Name and description**: from the manifest (`package.json`, `pyproject.toml`, `pom.xml`…) or from the README.
- **Deploy**: where the project really runs, in one or two words. It is free text: `vercel` (if there is `vercel.json` or `.vercel/`), `vps` (systemd units, nginx/caddy, `docker-compose.yml` on a server), but also `raspberry`, `local`, `github-pages`… If it is not clear, ask.
- **Mode**: look at the remote given in the context. If `gh` is installed, `gh repo view --json visibility`. If the repo is **public** suggest `private` (the memory stays outside the repo, in `~/.pullmino/vault/`); if it is private suggest `public` (the memory lives in `.pullmino/` and is versioned). If you cannot tell the visibility, ask.
- **Language**: the memory's language. The default is `language` in the global config (`~/.pullmino/config.yml`), otherwise English. If the user talks to you in another language, suggest that one.

## Step 2 — Read the project

Goal: understand what it does, how it is built, how to start it. Read, do not guess.

- Start from the structure and the list of largest and most changed files in the context. Ignore lockfiles, build folders, binary assets, generated or third-party code.
- Manifests, README, `CLAUDE.md`, existing documents, deploy config, entry points, database schema, routes/APIs, tests.
- **If the project already has documents of its own** (architecture, roadmap, installation guide): read them, they are the best source after the user. In the memory sum them up and point to them, without copying them. What you take from there has provenance `documento`.
- **Large repos** (over ~300 files): go one folder at a time. For each folder note in 3–5 lines what it contains, then build the overall picture from these notes. Read in full only the files that carry the architecture.
- Never read `.env*` files: for environment variables `.env.example` or the places in the code where they are used are enough.

## Step 3 — Reconstruct the history

- The commit messages are in the context, oldest first.
- Find the **phases** of the project (start, big features added, rewrites, changes of direction). Look at the diff of the key commits only (`git show --stat <hash>`, then the diff if needed). Do not read the whole history line by line.
- If `gh` is available: merged PRs and issues (`gh pr list --state merged --limit 50`, `gh issue list --state all --limit 50`). They often hold the why.
- **Claude Code session transcripts**, if they are still there:
  - the context lists them;
  - `pullmino sessions show <file>` prints only what the user wrote.

  They are the best source for understanding intentions. Read the largest and most recent ones (at most ten or so) and look for requests, changes of mind, stated constraints. What the user wrote there counts as provenance `utente`.
- The retroactive journal is **compressed by phase**: 3–8 entries in all, not one per commit. Each entry has the date the phase ended and, in its anchor, `head=<hash of the last commit of the phase>`. The newest entry, at the top, **has no `head`**: `pullmino apply` adds it.

## Step 4 — Fragile areas and open points

- `TODO`, `FIXME`, `HACK` and most changed files: they are in the context.
- Very large files, duplicated logic, untested parts, commented workarounds, very old dependencies.
- For `NEXT.md`: TODOs, open issues, unmerged branches and uncommitted changes (in the context), the last items of the README or of files like `TASKS.md`.

Report only what really matters: 3–8 well-explained fragile areas are worth more than thirty lines.

## Step 5 — Interview

Before writing, show the user:

1. **What you understood**, in 8–12 lines: what the project is, how it is built, the phases of its history.
2. **What you could not reconstruct**, as targeted, concrete questions. From 3 to 6, the most important ones. Examples:
   - "In March you moved from SQLite to Postgres: why?"
   - "Is the `legacy/` folder still used or can it be ignored?"
   - "What was the next thing you wanted to do?"
   - "Is there something you know is broken or fragile that the code does not show?"

Ask the questions in a single text message. The user can answer all of them, some of them, or write "skip". Do not insist.

The answers go into the memory with provenance `utente`. What is written in a project document or in a PR is `documento` (say which). Everything that remains inferred from code and commits is `ricostruito`. An entry that mixes sources is split, or takes the least reliable provenance. **Never present a hypothesis as a fact**: in reconstructed decisions write "probably", or "reason unknown".

## Step 6 — Create the memory and connect the agent

1. Ask the user whether they want to add to the repo's `CLAUDE.md` the section that tells the agent to read the memory before working and to finish with `/pullmino-wrap`. In a public repo also ask whether it is fine for that section to be public.
2. Create the memory (config and registry) with the values confirmed in step 1:
   ```
   pullmino init --yes --name "<name>" --description "<description>" --deploy "<where it runs>" --mode <public|private> --language <code> [--claude-md]
   ```
   Add `--claude-md` only if the user said yes: the command adds the right section for the chosen mode and language, without duplicating it.
3. If `CLAUDE.md` was changed and needs committing, do it **now**, before writing the content, in a commit of its own:
   ```
   git add CLAUDE.md && git commit -m "Connect the PullMino memory in CLAUDE.md" -- CLAUDE.md
   ```
   That way the newest journal entry records a HEAD that already includes this commit.

## Step 7 — Write the content

1. Prepare a YAML file outside the repo (e.g. `/tmp/pullmino-ops.yml`) with six `create` operations, one per file, starting from the templates in `~/.claude/skills/pullmino-bootstrap/templates/<language>/` (`en` or `it`; for other languages start from `en` and translate the headings). Replace every `{{…}}` placeholder; remove the sections that make no sense for this project instead of leaving them empty. Keep to the maximum lengths in `FORMAT.md`. Do not write the hash in the anchors.
2. Try it: `pullmino apply /tmp/pullmino-ops.yml --dry-run`. Fix the rejected operations.
3. Apply: `pullmino apply /tmp/pullmino-ops.yml --commit "memory bootstrap"`.
   - In `public` mode the command commits only the memory files, without pushing. If the repo works with branches and pull requests, create the branch first and follow that habit.
   - In `private` mode it commits nothing.
4. Check with `pullmino check`:
   - errors (referenced files that do not exist, duplicate ids): fix them with `replace` operations and apply again;
   - referenced but unversioned files: the text must say they are not committed, and they must not be among the files "to read first";
   - it must report "0 commits" to cover.

## Wrapping up

Sum up in a few lines: where the memory is (`pullmino status`), how many entries are `ricostruito` and should be confirmed, which referenced files are not versioned, which questions were left unanswered. Suggest trying `/pullmino-tour`.
