import fs from 'node:fs';
import path from 'node:path';
import { git } from '../git/git.js';

/**
 * File citati in un testo di memoria (tra backtick), relativi alla radice del repo.
 * Si considerano i percorsi con almeno una "/" e i nomi di file con estensione.
 */
export function refsIn(text: string): string[] {
  const refs = new Set<string>();
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    let ref = (m[1] ?? '').trim();
    if (/[\s*<>|$=]/.test(ref)) continue;
    if (/^(https?:|~|\/|\.pullmino\/|@)/.test(ref)) continue;
    ref = ref.replace(/:\d+(-\d+)?$/, '');
    if (!ref.includes('/') && !/^[\w.-]+\.\w{1,8}$/.test(ref)) continue;
    refs.add(ref);
  }
  return [...refs];
}

export interface RefCheck {
  /** Percorsi con una "/" che non esistono più. */
  broken: string[];
  /** File che esistono ma che git non versiona: chi legge la memoria altrove non li trova. */
  untracked: string[];
  /** File esistenti e versionati. */
  valid: string[];
}

export function checkRefs(root: string, text: string): RefCheck {
  const result: RefCheck = { broken: [], untracked: [], valid: [] };
  for (const ref of refsIn(text)) {
    if (!fs.existsSync(path.join(root, ref))) {
      // Un nome senza cartella può stare ovunque nel repo: non lo si dà per rotto.
      if (ref.includes('/')) result.broken.push(ref);
    } else if (!git(['ls-files', '--', ref], root)) result.untracked.push(ref);
    else result.valid.push(ref);
  }
  return result;
}
