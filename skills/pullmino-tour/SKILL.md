---
name: pullmino-tour
description: The re-entry tour of a project - reads the PullMino memory and gives a short briefing on what the project is, how it is built, where things were left, what changed since the last visit and what to watch out for. Use it when the user comes back to a project after a break and says "where was I?", "refresh my memory on this project", "give me the rundown", "what is this project?", "dove ero rimasto?", "fammi il punto", or types /pullmino-tour (with `--short` for the short version).
---

# pullmino-tour — the re-entry tour

The user comes back to a project after days or months. In less than five minutes of reading they must know what it is, how it is built, where they left off and what to do now.

This skill **only reads**: it changes neither the memory nor the code.

There is also the terminal command `pullmino tour`, which builds the same briefing without an LLM. The skill adds what the command cannot do: choose what matters and summarize.

## First of all

1. Run `pullmino tour --json --no-record` from the repo folder. It gives you the parts of the briefing already extracted from the memory (`parts`), the state (`state`) and the details (`status`).
   - If the memory does not exist, say so and suggest `/pullmino-bootstrap`. Stop.
2. If a part is truncated or you need more (for example a decision that explains the architecture), read the file in the memory folder given in `status.dir`.

The briefing is built **from the memory**. Do not reread the code to rewrite it: if the memory is wrong or old, the tour must point it out, not hide it.

## The briefing

Write it in the memory's language (`status.language`), in this order. It must fit in one or two screens: choose what matters, do not copy the files.

1. **In short** — what the project is, what it is for, what state it is in, how to start it (the exact commands). At most 5 lines.
2. **How it is built** — the essential map: the main parts and how they talk to each other. 5–8 lines or a small diagram.
3. **Where you left off** — where you were, the next thing to do, what is broken, and the last one or two sessions from the journal, with their date.
4. **What changed since the last visit** — the commits that arrived since the last tour, summarized by theme (not listed one by one). If it is the first tour, say so and skip the comparison.
5. **Watch out for** — the 2–4 fragile areas most relevant to what needs doing now, with the file.
6. **Read these first** — 3–5 files, each with the reason.

With the `--short` argument write only points 1 and 3.

## Honesty about the state of the memory

Right after the briefing, in a **State of the memory** section, report only what there is to report:

- **Uncovered commits**: how many and from when, what they are about according to the commit messages, and that the briefing does not include them. Suggest `/pullmino-wrap` to catch up.
- **Sessions closed without a wrap** (`status.unwrapped_sessions`): how many and from when. The memory does not know the why of that work.
- **Uncommitted work** in the repo.
- **Referenced files that no longer exist**: they are the sign that that part of the memory has aged.
- **Referenced but unversioned files**: they exist only in this working copy. If there are many, it is important work not yet committed: say so.
- **Hypotheses**: when you report something that comes from a `ricostruito` entry, mark it "(hypothesis)" (in the memory's language). `documento` entries are not marked.
- **Age**: if the newest journal entry is older than three months, say so.

If everything is fine, one line is enough: "Memory up to date with the latest commit."

## Wrapping up

1. Record the visit: `pullmino tour --record-only`.
2. End with a single line suggesting the most sensible next step: the first item of "To do", or the catch-up `wrap` if the memory is behind.
