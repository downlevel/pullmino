# PullMino memory format

Rules shared by all PullMino skills. Read them in full before reading or writing the memory.

## The main rule

**Never edit the memory files directly** (no Edit, Write, sed). Write only through `pullmino apply`, which enforces the guarantees: it protects what the user wrote by hand, redacts secrets, writes everything or nothing, records HEAD in the journal and makes the commit.

If the `pullmino` command does not exist, stop and tell the user (it is installed with `npm link` in the PullMino project folder).

## Where the memory lives

```
pullmino status
```

tells you where the memory is, up to which commit it is current, which commits are still to be covered, which referenced files no longer exist or are not versioned, and which sections are protected. Do not work these out by hand.

| Mode | Memory folder | Git commit |
|---|---|---|
| `public` | `<repo>/.pullmino/` | yes, one commit marked `[pullmino]` |
| `private` | `~/.pullmino/vault/<id>/` | no, no files in the repo |

## The files

| File | Content | Rough maximum length |
|---|---|---|
| `config.yml` | id, name, description, language, deploy (free text: `vps`, `vercel`, `raspberry`, `local`…), mode | — |
| `OVERVIEW.md` | what it is, what it is for, stack, how to start it, where it runs | 60 lines |
| `ARCHITECTURE.md` | modules, main flows, external dependencies, where the important logic lives | 120 lines |
| `DECISIONS.md` | decisions: context, choice, rejected alternatives | 15 lines per entry |
| `JOURNAL.md` | journal by session, newest entry first | 150 lines |
| `NEXT.md` | where I left off, what is missing, what is broken, ideas | 50 lines |
| `HOTSPOTS.md` | fragile areas, hacks, technical debt | 60 lines |

The templates are in `~/.claude/skills/pullmino-bootstrap/templates/<language>/` (`en` or `it`; for any other language start from `en` and translate the headings).

## Language

Write the memory in the language set in `config.yml` (`language`). This applies to everything you write: section titles, journal entries, decisions.

Some words are **identifiers**, not text, and always stay as they are, whatever the language: the section ids in the anchors (`punto`, `da-fare`, `rotto`, `idee`, `in-breve`, `avvio`, `mappa`, `da-leggere`…) and the provenance values (`sessione`, `utente`, `documento`, `ricostruito`). The commands look for them by name.

## Writing rules

1. **Write for a human coming back after months.** Short, complete sentences, no internal jargon, no lists of files without an explanation. One thing less is better than one page more.
2. **Use the language set in `config.yml`** (see above).
3. **Reference concrete files**: paths relative to the repo root, in backticks, with at least one `/` when possible (e.g. `src/auth/session.ts`, `src/auth/session.ts:42`). Reference only files that really exist: they are checked (except in the journal, which is history: an entry may mention a file that was later deleted). Do not put in backticks things that are not files but contain a `/` (e.g. the name of a GitHub repo).
4. **Unversioned files.** If you reference a file that git does not track (not committed yet, or ignored), say so in the text ("not committed") and do not list it among the files "to read first": whoever reads the memory from another copy of the repo will not find it.
5. **Do not duplicate the project's documents.** If the project already has documents of its own (an `ARCHITECTURE.md` at the root, a roadmap, an installation guide), the memory sums them up in a few lines and points to them. It does not copy them.
6. **Do not make up reasons.** If you do not know why something is done a certain way, say so ("reason unknown") or ask the user.
7. **Never secrets.** Do not read `.env*` files. Never write keys, tokens, passwords or connection strings with credentials into the memory: write only the variable name. `pullmino apply` redacts what it recognizes, but do not rely on it.
8. **Targeted changes.** Change only the sections that need to change.

## Anchors

Every managed section has an anchor right below its title:

```markdown
## Authentication
<!-- pm:id=auth hash=3fa9c1d2 -->
```

- The **id** is short, lowercase, hyphenated, stable over time and unique in the file. Operations refer to sections by id, not by title.
- The **hash** is written by `pullmino apply`: never write it or fix it yourself. It is how hand edits are recognized.

## Provenance

Every entry in `DECISIONS.md` and `JOURNAL.md` states where its information comes from. The values are identifiers and stay in Italian:

| Value | Meaning | Reliability |
|---|---|---|
| `sessione` | said or decided during the current work session | high |
| `utente` | written or confirmed by the user | high |
| `documento` | written in a project document (README, architecture document, roadmap, PR description): say which | good, but may be out of date |
| `ricostruito` | inferred afterwards from code and commits, without anyone having written it down | hypothesis |

- Never promote a `ricostruito` entry to `utente` on your own: it needs the user's explicit confirmation.
- An entry has a single provenance. If it mixes different sources, split it into two entries or use the least reliable provenance among them.

## Operations

Write the operations in a YAML file **outside the repo** (for example in `/tmp`), then:

```
pullmino apply /tmp/pullmino-ops.yml --dry-run      # shows the diff, writes nothing
pullmino apply /tmp/pullmino-ops.yml --commit "wrap: <title>"
```

In YAML, multi-line text goes in a `|` block, with no need to escape quotes and backticks:

```yaml
# New journal entry, at the top. Today's date and HEAD are added by the command.
- op: journal-add
  title: Magic link login
  source: sessione
  content: |
    - Replaced password login with a magic link, because users kept forgetting their password (`src/auth/magic.ts`).
    - Rejected OAuth: too much work for a single user.

# Updates today's journal entry (second wrap in the same session).
- op: journal-update
  title: Magic link login and profile page     # optional
  append: |
    - Added the profile page (`src/app/profile/page.tsx`).

# Replaces the content of an existing section (title and anchor stay).
- op: replace
  file: NEXT.md
  id: punto
  content: |
    Login works. I was about to wire up the notifications.

# Adds a new section at the end of the file (or after the section given in "after").
- op: add
  file: DECISIONS.md
  id: d-004
  title: D-004 · Magic link instead of a password
  source: sessione
  date: 2026-11-14
  content: |
    **Context:** …
    **Choice:** …
    **Rejected alternatives:** …
    **Files:** `src/auth/magic.ts`

# Sums up all the journal entries of one month in a single entry (only months older than 60 days,
# after the user says yes). Date, HEAD and provenance are taken by the command from the entries it replaces.
- op: journal-compact
  month: 2026-08
  content: |
    - Rewrote the data import, because the old one lost duplicate rows (`src/import/run.ts`).
    - Dropped the dark theme: too much work for how much it is used.

# Deletes a section: only after the user says yes, with --allow-delete.
- op: delete
  file: HOTSPOTS.md
  id: fragile-login

# Creates a file that does not exist yet (bootstrap only): the content is the whole file, with anchors without a hash.
- op: create
  file: OVERVIEW.md
  content: |
    # name – Overview

    ## In short
    <!-- pm:id=in-breve -->
    …
```

What the command does, and what you must do with the result:

- **Rejected operations.** An operation on an id that does not exist, malformed, or on a protected section is rejected and reported; the others are applied. Always read the list of rejected operations and fix them.
- **Protected sections.** A section marked `<!-- pullmino:manual -->` or edited by hand by the user is not overwritten. Show the user the change you would like to make and, only after an explicit yes, repeat with `--force <id>` (for the journal entry: `--force journal`).
- **Secrets.** If the command reports that it redacted something, tell the user.
- **Length warnings.** Shorten or compact.

## Journal entries

- One entry per session, not one per commit. Several nearby commits with the same purpose go in the same entry.
- If the memory is updated several times in the same session, update that session's entry (`journal-update`) instead of adding another one. Entries from other sessions are never changed.
- 2–6 points: what was done *and why*, with the main files.
- When the journal goes over its maximum length, `pullmino context wrap` lists the months that can be compacted: offer the user to sum them up in one entry per month (`journal-compact`). The summary entry takes the least reliable provenance among those it replaces.

## Decision entries

```markdown
## D-003 · Title of the decision
<!-- pm:id=d-003 source=sessione date=2026-11-14 -->
**Context:** the problem to solve.
**Choice:** what was decided.
**Rejected alternatives:** what was not chosen, and why.
**Files:** `src/...`
```

Use the labels in the memory's language (in Italian: **Contesto**, **Scelta**, **Alternative scartate**, **File**). Numbering is sequential, new entries go at the end. A superseded decision is not deleted: add `**Status:** superseded by D-00X` (in Italian: `**Stato:** sostituita da D-00X`).

## Never

- Edit memory files without going through `pullmino apply`.
- Edit source code or any file outside the memory (only exception: the section in `CLAUDE.md`, after confirmation, through `pullmino init --claude-md`).
- `git push`.
- Write the memory during development work: it is written only with `/pullmino-bootstrap` and `/pullmino-wrap`.
