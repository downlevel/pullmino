import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { requireMemory, type MemoryFile, type Target } from '../core/project.js';
import { git } from '../git/git.js';
import { LINE_LIMITS, loadMemoryFiles } from '../memory/load.js';
import { checkRefs } from '../memory/refs.js';
import { entryDate } from '../memory/sections.js';
import { redactSecrets } from '../safety/secrets.js';
import { getStatus } from './status.js';

export interface Finding {
  level: 'error' | 'warning';
  code: string;
  file?: MemoryFile;
  message: string;
}

export interface CheckReport {
  ok: boolean;
  findings: Finding[];
}

export interface CheckOptions extends Target {
  /** Commits on a section's area beyond which it is considered stale. */
  stale?: number;
  today?: string;
}

/** Files whose ageing is worth measuring: they describe the current state, not the history. */
const LIVING: MemoryFile[] = ['OVERVIEW.md', 'ARCHITECTURE.md', 'HOTSPOTS.md'];

export function runCheck(options: CheckOptions = {}): CheckReport {
  const { root, memory } = requireMemory(options);
  const status = getStatus(options).memory;
  if (!status) throw new Error('memory not found');
  const files = loadMemoryFiles(memory.dir);
  const findings: Finding[] = [];
  const add = (level: Finding['level'], code: string, message: string, file?: MemoryFile) =>
    findings.push({ level, code, message, ...(file ? { file } : {}) });

  for (const file of status.missing_files) add('error', 'missing-file', `${file} is missing`, file);

  for (const [file, { text, doc }] of files) {
    const ids = new Set<string>();
    for (const section of doc.sections) {
      if (section.kind === 'plain') {
        add('warning', 'no-anchor', `section "${section.title}" has no anchor: PullMino does not manage it`, file);
      } else if (section.kind === 'id') {
        const id = section.attrs.id ?? '';
        if (ids.has(id)) add('error', 'duplicate-id', `id "${id}" is used by more than one section`, file);
        ids.add(id);
      } else {
        if (!section.attrs.head) add('error', 'entry-without-head', `entry "${section.title}" does not record HEAD`, file);
        if (!entryDate(section)) add('error', 'entry-without-date', `entry "${section.title}" does not start with a YYYY-MM-DD date`, file);
      }
    }
    if (file === 'JOURNAL.md' && doc.sections.some((s) => s.kind !== 'entry')) {
      add('warning', 'mixed-journal', 'the journal contains sections that are not entries', file);
    }
    const secrets = redactSecrets(text).found;
    if (secrets.length) add('error', 'secret', `possible secret in the memory (${[...new Set(secrets)].join(', ')})`, file);

    const limit = LINE_LIMITS[file];
    if (file === 'DECISIONS.md') {
      for (const s of doc.sections) {
        if (s.body.length > limit + 2) add('warning', 'too-long', `entry "${s.title}" is longer than ${limit} lines`, file);
      }
    } else if (text.split('\n').length - 1 > limit) {
      add('warning', 'too-long', `${text.split('\n').length - 1} lines, over the rough limit of ${limit}`, file);
    }
  }

  for (const b of status.broken_refs) add('error', 'broken-ref', `references a file that no longer exists: ${b.ref}`, b.file);
  // One warning per referenced file, not one for every place it appears.
  const untracked = new Map<string, string[]>();
  for (const u of status.untracked_refs) untracked.set(u.ref, [...(untracked.get(u.ref) ?? []), u.file.replace('.md', '')]);
  for (const [ref, where] of untracked) {
    add('warning', 'untracked', `${ref} is referenced in the memory (${where.join(', ')}) but git does not track it`);
  }
  for (const p of status.protected_sections) {
    if (p.reason === 'edited') add('warning', 'edited-by-hand', `section "${p.id}" was edited by hand: PullMino does not overwrite it`, p.file);
  }
  if (status.unstamped_sections) {
    add('warning', 'no-hash', `${status.unstamped_sections} sections without a hash: \`pullmino stamp\` turns on the protection of manual edits`);
  }
  if (status.pending_commits.length) {
    add('warning', 'memory-behind', `${status.pending_commits.length} ${status.pending_commits.length === 1 ? 'commit' : 'commits'} not yet recorded in the memory: run /pullmino-wrap`);
  }
  for (const u of status.unwrapped_sessions) {
    add('warning', 'session-without-wrap', `the session closed on ${u.ended_at.slice(0, 10)} left ${u.commits} unrecorded ${u.commits === 1 ? 'commit' : 'commits'}: the memory does not know their why`);
  }
  if (status.coverage_basis === 'date') {
    add('warning', 'history-rewritten', `commit ${status.last_covered_commit} recorded in the journal is no longer in the history: coverage estimated by date`);
  }
  if (status.last_entry_date) {
    const today = new Date(options.today ?? new Date().toISOString().slice(0, 10));
    const days = Math.floor((today.getTime() - new Date(status.last_entry_date).getTime()) / 86_400_000);
    if (days > 90) add('warning', 'old-journal', `the newest journal entry is ${days} days old`, 'JOURNAL.md');
  }

  // Ageing: how many commits touched the files a section references after the memory file was last changed.
  const threshold = options.stale ?? 10;
  for (const file of LIVING) {
    const loaded = files.get(file);
    if (!loaded) continue;
    const full = path.join(memory.dir, file);
    const since =
      memory.mode === 'public'
        ? git(['log', '-1', '--format=%H', '--', path.relative(root, full)], root)
        : null;
    const range = since ? [`${since}..HEAD`] : [`--since=${fs.statSync(full).mtime.toISOString()}`];
    for (const section of loaded.doc.sections) {
      if (section.kind !== 'id') continue;
      const refs = checkRefs(root, section.body.join('\n')).valid;
      if (!refs.length) continue;
      const out = git(['log', '--format=%h', ...range, '--', ...refs], root);
      const count = out ? out.split('\n').filter(Boolean).length : 0;
      if (count >= threshold) {
        add('warning', 'stale', `section "${section.attrs.id}": ${count} commits on the files it references since its last update`, file);
      }
    }
  }

  return { ok: !findings.some((f) => f.level === 'error'), findings };
}

export function printCheck(report: CheckReport): void {
  if (!report.findings.length) {
    console.log(pc.green('✓ Memory valid, nothing to report.'));
    return;
  }
  for (const f of report.findings) {
    const mark = f.level === 'error' ? pc.red('✗ error') : pc.yellow('! warning');
    console.log(`${mark}  ${f.file ? pc.bold(f.file) + ': ' : ''}${f.message}`);
  }
  const errors = report.findings.filter((f) => f.level === 'error').length;
  const warnings = report.findings.length - errors;
  console.log(`\n${errors} ${errors === 1 ? 'error' : 'errors'}, ${warnings} ${warnings === 1 ? 'warning' : 'warnings'}.`);
}
