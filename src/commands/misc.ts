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

/** Aggiunge l'hash alle sezioni che non ce l'hanno: da quel momento le modifiche manuali sono riconosciute. */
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

/** Titoli predefiniti del commit di `stamp --commit`. */
export const STAMP_TITLE = 'stamp: hash aggiunti alle sezioni';
export const MEMORY_TITLE = 'memoria aggiornata';

/** Un'ancora senza hash tolta dal diff: è il segno che uno stamp non ancora committato ha aggiunto gli hash. */
const UNSTAMPED_ANCHOR_REMOVED = /^-<!-- pm:(?![^\n]*\bhash=)[^\n]*-->/m;

/**
 * Committa la memoria con un commit marcato `[pullmino]` e i soli file della memoria.
 * Vale anche se lo stamp è già stato fatto e i file sono rimasti non committati.
 * Il titolo, se non è indicato, dice cosa contiene davvero il commit: gli hash aggiunti da `stamp`
 * oppure, quando non ce ne sono di nuovi, un aggiornamento della memoria.
 * In modalità private la memoria sta fuori dal repo: nessun commit.
 */
export function commitStamp(target: Target = {}, title?: string): { committed: boolean; hash: string | null } | null {
  const { root, memory } = requireMemory(target);
  if (memory.mode !== 'public') return null;
  const hashesAdded = UNSTAMPED_ANCHOR_REMOVED.test(git(['diff', 'HEAD', '--', '.pullmino'], root) ?? '');
  return commitMemory(root, title?.trim() || (hashesAdded ? STAMP_TITLE : MEMORY_TITLE));
}

/** Sezioni protette: l'elenco che una skill deve conoscere prima di proporre modifiche. */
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

/** Collega le skill del pacchetto in ~/.claude/skills (o nella cartella indicata). */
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
