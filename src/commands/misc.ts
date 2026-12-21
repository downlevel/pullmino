import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { packageRoot, writeFileAtomic } from '../core/paths.js';
import { requireMemory, type MemoryFile, type Target } from '../core/project.js';
import { commitMemory } from '../git/commitMemory.js';
import { git } from '../git/git.js';
import { loadMemoryFiles } from '../memory/load.js';
import { stampMissing } from '../memory/ops.js';
import { protection } from '../memory/sections.js';

/** Adds the hash to the sections that have none: from then on manual edits are recognized. */
export function runStamp(target: Target = {}): { file: MemoryFile; stamped: number }[] {
  const { memory } = requireMemory(target);
  const report: { file: MemoryFile; stamped: number }[] = [];
  for (const [file, { text }] of loadMemoryFiles(memory.dir)) {
    const result = stampMissing(text);
    if (result.stamped) {
      writeFileAtomic(path.join(memory.dir, file), result.text);
      report.push({ file, stamped: result.stamped });
    }
  }
  return report;
}

/** Default titles of the `stamp --commit` commit. */
export const STAMP_TITLE = 'stamp: hashes added to the sections';
export const MEMORY_TITLE = 'memory updated';

/** An anchor without a hash removed in the diff: the sign that a stamp not yet committed added the hashes. */
const UNSTAMPED_ANCHOR_REMOVED = /^-<!-- pm:(?![^\n]*\bhash=)[^\n]*-->/m;

/**
 * Commits the memory with a commit marked `[pullmino]` and only the memory files.
 * It also works if the stamp was already done and the files were left uncommitted.
 * The title, if not given, says what the commit really contains: the hashes added by `stamp`
 * or, when there are no new ones, an update of the memory.
 * In private mode the memory is outside the repo: no commit.
 */
export function commitStamp(target: Target = {}, title?: string): { committed: boolean; hash: string | null } | null {
  const { root, memory } = requireMemory(target);
  if (memory.mode !== 'public') return null;
  const hashesAdded = UNSTAMPED_ANCHOR_REMOVED.test(git(['diff', 'HEAD', '--', '.pullmino'], root) ?? '');
  return commitMemory(root, title?.trim() || (hashesAdded ? STAMP_TITLE : MEMORY_TITLE));
}

/** Protected sections: the list a skill needs to know before suggesting changes. */
export function protectedSections(target: Target = {}) {
  const { memory } = requireMemory(target);
  const list: { file: MemoryFile; id: string; reason: string }[] = [];
  for (const [file, { doc }] of loadMemoryFiles(memory.dir)) {
    for (const s of doc.sections) {
      const why = protection(s);
      if (why) list.push({ file, id: s.attrs.id ?? 'journal', reason: why });
    }
  }
  return list;
}

/** Links the package's skills into ~/.claude/skills (or the given folder). */
export function installSkills(dest?: string): { skill: string; link: string }[] {
  const source = path.join(packageRoot(), 'skills');
  const target = dest ?? path.join(os.homedir(), '.claude', 'skills');
  fs.mkdirSync(target, { recursive: true });
  const done: { skill: string; link: string }[] = [];
  for (const name of fs.readdirSync(source)) {
    if (!name.startsWith('pullmino-')) continue;
    const link = path.join(target, name);
    fs.rmSync(link, { force: true, recursive: false });
    fs.symlinkSync(path.join(source, name), link);
    done.push({ skill: name, link });
  }
  return done;
}
