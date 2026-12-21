---
name: pullmino-wrap
description: Closes a development session by updating the project's PullMino memory - journal, next steps, decisions taken, fragile areas - from what happened in the session and from the commits not yet recorded. Use it at the end of a session, when the user says "let's wrap up", "that's it for today", "update the memory", "save where we got to", "do the wrap", "chiudiamo", "per oggi basta", "aggiorna la memoria", "fai il wrap", or types /pullmino-wrap.
---

# pullmino-wrap — closing a session

This is the **only moment** when the project memory is updated. Your advantage over any after-the-fact analysis: you have just been in the session, so you know *why* things were done, which alternatives were rejected and what was left half-done. Use that, do not just summarize the diffs.

## First of all

1. Read `~/.claude/skills/pullmino-wrap/FORMAT.md` in full: format, rules and operation syntax.
2. Run `pullmino context wrap` from the repo folder. It gives you, already filtered: the commits to cover with their diffs, split between those of this session and those made outside it; the sessions closed without a wrap; uncommitted work; clues about possible decisions; the journal months to compact; the state of the memory and the protected sections.
   - If the memory does not exist, suggest `/pullmino-bootstrap` and stop.
3. Read `NEXT.md` and the first two or three entries of `JOURNAL.md` in the memory folder. Read the other files only if you need to change them.

Write everything in the memory's language (`language` in `config.yml`, also shown by `pullmino status`), even if the user talks to you in another one.

## Step 1 — Gather

Put together three sources, in this order of reliability:

1. **The current session**: what the user asked for, what was done, what was decided and why, what was tried and rejected, what did not work. Provenance `sessione`.
2. **The commits to cover and the uncommitted work**, from the context.
3. **Commits that do not come from this session** (made earlier, or elsewhere): sum them up in a separate journal entry with provenance `ricostruito`. Do not attribute reasons to them that you do not know.
   - The context lists them under "Made outside this session", with the full text of the commit messages. If it says that the start of the session is not known, tell them apart yourself: only the commits you made in this conversation are yours.
   - If the context lists "Sessions closed without a wrap", the why of those commits may be in the transcripts: `pullmino sessions` lists them, `pullmino sessions show <file>` prints what the user wrote. What the user wrote there counts as provenance `utente`; the rest stays `ricostruito`.

If there is nothing to record (no commits to cover, no changes, no decisions taken in the session) say so in one line and stop: do not write empty entries.

If you already did a wrap in this conversation, gather only what happened **after** it: the rest is already in the memory.

## Step 2 — Three questions

Ask the user, in a single short message:

1. **Where did you get to?**
2. **What is missing?**
3. **What is broken?**

For each question suggest the answer you draw from the session, so the user only has to confirm or correct. They can write "ok" or "skip": in that case use your suggestions. If the user already said these things during the session, do not ask again: sum them up and ask only for confirmation.

## Step 3 — Prepare the operations

Write the operations in a YAML file outside the repo (e.g. `/tmp/pullmino-ops.yml`), with the syntax described in `FORMAT.md`:

- **Journal** — `journal-add`: one entry for this session, 2–6 points on what was done *and why*, with the main files.
  - **Commits made outside the session**: a second `journal-add` with `source: ricostruito` and the `date` of the last of those commits. Put it **first** in the operations file: every `journal-add` goes to the top, so this session's entry goes last.
  - **Second wrap in the same session**: if in this conversation you already wrote the entry (with an earlier wrap or with the bootstrap), use `journal-update` with `append`, and `title` if the title no longer describes the session.
  - An entry from another session is never touched, even if it is from today: in that case `journal-add`.
- **`NEXT.md`** — `replace` the sections that change: update "where I left off"; remove what was done; add what came up; the next concrete thing goes first. It must stay short: it is the page read when coming back.
- **`DECISIONS.md`** — `add`: if a choice was made in the session that six months from now someone will ask "why is it like this?" about (a library, a data schema, an architecture, something given up). **Show the entry to the user and include it only after confirmation.** Do not record implementation details as decisions.
  - Start from what was said in the session, then look at "Possible decisions to record" in the context: dependencies added or removed, data schema, deploy, folders created or removed, commits that talk about a replacement. They are clues: for each one ask yourself whether there is a choice behind it, and if you do not know the why ask the user instead of making it up.
  - A decision that supersedes another one does not delete it: `replace` the old one adding the "superseded by D-00X" status line described in `FORMAT.md`.
- **Journal compaction** — only if the context has the "Journal to compact" section: suggest the listed months to the user and, after a yes, one `journal-compact` per month. The summary keeps the facts and the whys that are still needed, in 3–6 points, and adds nothing the original entries do not say.
- **`ARCHITECTURE.md`, `OVERVIEW.md`** — `replace` of the single section, only if the session really changed modules, flows, stack, start commands or deploy.
- **`HOTSPOTS.md`** — `add` for new fragile areas (hacks introduced, workarounds, "it works but I don't know why"); `delete` for those resolved, after confirmation.

Also check, from the context:

- **Referenced files that no longer exist**: if in this session a file was moved or deleted, fix the section that references it.
- **Referenced but unversioned files**: if they are now committed there is nothing to do; otherwise the text must say they are not.

## Step 4 — Apply

1. Try it: `pullmino apply /tmp/pullmino-ops.yml --dry-run`. Read the diff and the rejected operations.
2. **Protected sections**: if an operation is rejected because the section was edited by hand or is marked manual, show the user what you would like to change. Only after a yes, add `--force <id>`; otherwise drop the operation.
3. Apply: `pullmino apply /tmp/pullmino-ops.yml --commit "wrap: <title of the journal entry>"`, with any confirmed `--force` and `--allow-delete`.
   - In `public` mode the command makes a single commit with only the memory files. In `private` mode it commits nothing.
   - If the command refuses the commit because the git author is not configured, pass it on to the user with the instructions the command prints.
4. Check that the output says "Commits still to cover: 0" and that no warnings are left. Do not push.
5. Close with a 3–5 line summary: what you recorded, the next thing to do according to `NEXT.md`, and anything the user should sort out (uncommitted work, unconfirmed decisions, redacted secrets).

## Non-interactive mode (`--auto`)

If the argument starts with `--auto`, you are running without a user: `pullmino wrap --auto` launched you to catch up commits left out of the memory. The argument after `--auto` is the path to write the operations file to. In this mode:

- **Ask no questions** and wait for no confirmation: nobody will answer.
- There is no session to remember. Write **a single journal entry** with `source: ricostruito`, from the commits to cover and their messages. The why written in a commit message (the context shows it under the title, with `>`) is reported, saying that it comes from the message. Where it is not written, write "reason unknown" (in the memory's language).
- Update `NEXT.md` only to remove what the commits show as done. Do not rewrite "where I left off" by guesswork.
- **Nothing that needs a confirmation**: no entries in `DECISIONS.md`, no `delete`, no `journal-compact`, no `--force`. If an operation is rejected because the section is protected, drop it.
- List the possible decisions you see in the context in the last point of the journal entry ("To confirm: …"), so that the next interactive wrap can suggest them.
- Fix referenced files that no longer exist, if the commits show where they went.
- Apply with `pullmino apply <file> --commit "automatic wrap: <title>"` and close with the summary, saying that the entry is a reconstruction.
