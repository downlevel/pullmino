import fs from 'node:fs';
import { createTwoFilesPatch } from 'diff';
import YAML from 'yaml';
import pc from 'picocolors';
import { PullminoError } from '../core/errors.js';
import { requireMemory, type Target } from '../core/project.js';
import { pruneUnwrapped } from '../core/sessionLog.js';
import { commitMemory } from '../git/commitMemory.js';
import { headShort } from '../git/git.js';
import { LINE_LIMITS } from '../memory/load.js';
import { applyOps, type ApplyResult } from '../memory/ops.js';
import { parseMemory } from '../memory/sections.js';
import { getStatus } from './status.js';

export interface ApplyCommandOptions extends Target {
  /** YAML or JSON file with the operations; without it, standard input is read. */
  input?: string;
  dryRun?: boolean;
  force?: string[];
  allowDelete?: boolean;
  /** Title of the memory commit (public mode only). */
  commit?: string;
  today?: string;
}

export interface ApplyReport extends ApplyResult {
  dry_run: boolean;
  diff: string;
  warnings: string[];
  commit: { committed: boolean; hash: string | null } | null;
  pending_commits: number;
}

export function parseOps(text: string): unknown[] {
  // YAML includes JSON: this way an agent can write multi-line text with `|` blocks.
  let data: unknown;
  try {
    data = YAML.parse(text);
  } catch (e) {
    throw new PullminoError(`the operations are not valid YAML or JSON: ${(e as Error).message.split('\n')[0]}`);
  }
  const ops = Array.isArray(data) ? data : (data as { ops?: unknown } | null)?.ops;
  if (!Array.isArray(ops)) throw new PullminoError('expected a list of operations (YAML or JSON), or an object with an "ops" key.');
  return ops;
}

export function runApply(options: ApplyCommandOptions): ApplyReport {
  const { root, memory } = requireMemory(options);
  const text = options.input ? fs.readFileSync(options.input, 'utf8') : fs.readFileSync(0, 'utf8');
  const ops = parseOps(text);
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const result = applyOps(
    { memoryDir: memory.dir, head: headShort(root), today, language: memory.config.language },
    ops,
    { force: options.force, allowDelete: options.allowDelete, dryRun: options.dryRun },
  );

  const diff = result.changes
    .map((c) => createTwoFilesPatch(c.file, c.file, c.before ?? '', c.after, c.before === null ? 'new' : '', '', { context: 2 }))
    .join('\n');

  const warnings: string[] = [];
  for (const change of result.changes) {
    const limit = LINE_LIMITS[change.file];
    if (change.file === 'DECISIONS.md') {
      for (const s of parseMemory(change.after).sections) {
        if (s.body.length > limit + 2) warnings.push(`DECISIONS.md: entry "${s.title}" is longer than ${limit} lines`);
      }
    } else if (change.after.split('\n').length - 1 > limit) {
      warnings.push(`${change.file} is longer than its rough limit of ${limit} lines: shorten or compact it`);
    }
  }

  let commit: ApplyReport['commit'] = null;
  if (!options.dryRun && options.commit) {
    if (memory.mode === 'public') commit = commitMemory(root, options.commit);
    else warnings.push('private mode: the memory is outside the repo, no commit');
  }

  const status = options.dryRun ? null : getStatus(options).memory;
  // Sessions closed without a wrap whose commits are now in the journal are no longer reported.
  if (status) pruneUnwrapped(memory.config.id, root, status.pending_commits);
  if (status) {
    for (const b of status.broken_refs) warnings.push(`${b.file} references a file that does not exist: ${b.ref}`);
  }
  return { ...result, dry_run: !!options.dryRun, diff, warnings, commit, pending_commits: status?.pending_commits.length ?? 0 };
}

export function printApply(r: ApplyReport): void {
  if (r.dry_run) console.log(pc.yellow('Dry run (--dry-run): no file was written.\n'));
  if (r.diff) console.log(r.diff);
  console.log(pc.bold(`Operations applied: ${r.applied.length}`));
  for (const a of r.applied) console.log(`  ${pc.green('✓')} ${a.op} ${a.file}${a.id ? `#${a.id}` : ''}`);
  if (r.rejected.length) {
    console.log(pc.bold(pc.red(`Operations rejected: ${r.rejected.length}`)));
    for (const x of r.rejected) console.log(`  ${pc.red('✗')} #${x.index + 1} (${x.op}): ${x.reason}`);
  }
  for (const red of r.redactions) console.log(pc.yellow(`  ! operation #${red.index + 1}: redacted ${red.found.join(', ')}`));
  for (const w of r.warnings) console.log(pc.yellow(`  ! ${w}`));
  if (r.commit) console.log(r.commit.committed ? `Memory commit: ${r.commit.hash}` : 'No changes to commit.');
  if (!r.dry_run) console.log(`Commits still to cover: ${r.pending_commits}`);
}
