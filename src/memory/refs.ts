import fs from 'node:fs';
import path from 'node:path';
import { git } from '../git/git.js';

/**
 * Files referenced in a memory text (in backticks), relative to the repo root.
 * Paths with at least one "/" and file names with an extension are considered.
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
  /** Paths with a "/" that no longer exist. */
  broken: string[];
  /** Files that exist but git does not track: whoever reads the memory elsewhere will not find them. */
  untracked: string[];
  /** File esistenti e versionati. */
  valid: string[];
}

export function checkRefs(root: string, text: string): RefCheck {
  const result: RefCheck = { broken: [], untracked: [], valid: [] };
  for (const ref of refsIn(text)) {
    if (!fs.existsSync(path.join(root, ref))) {
      // A name without a folder can be anywhere in the repo: it is not considered broken.
      if (ref.includes('/')) result.broken.push(ref);
    } else if (!git(['ls-files', '--', ref], root)) result.untracked.push(ref);
    else result.valid.push(ref);
  }
  return result;
}
