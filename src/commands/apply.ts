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
  /** File YAML o JSON con le operazioni; senza, si legge lo standard input. */
  input?: string;
  dryRun?: boolean;
  force?: string[];
  allowDelete?: boolean;
  /** Titolo del commit della memoria (solo modalità public). */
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
  // YAML comprende il JSON: così un agente può scrivere testi su più righe con i blocchi `|`.
  let data: unknown;
  try {
    data = YAML.parse(text);
  } catch (e) {
    throw new PullminoError(`le operazioni non sono YAML o JSON valido: ${(e as Error).message.split('\n')[0]}`);
  }
  const ops = Array.isArray(data) ? data : (data as { ops?: unknown } | null)?.ops;
  if (!Array.isArray(ops)) throw new PullminoError('attesa una lista di operazioni (YAML o JSON), oppure un oggetto con la chiave "ops".');
  return ops;
}

export function runApply(options: ApplyCommandOptions): ApplyReport {
  const { root, memory } = requireMemory(options);
  const text = options.input ? fs.readFileSync(options.input, 'utf8') : fs.readFileSync(0, 'utf8');
  const ops = parseOps(text);
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const result = applyOps(
    { memoryDir: memory.dir, head: headShort(root), today },
    ops,
    { force: options.force, allowDelete: options.allowDelete, dryRun: options.dryRun },
  );

  const diff = result.changes
    .map((c) => createTwoFilesPatch(c.file, c.file, c.before ?? '', c.after, c.before === null ? 'nuovo' : '', '', { context: 2 }))
    .join('\n');

  const warnings: string[] = [];
  for (const change of result.changes) {
    const limit = LINE_LIMITS[change.file];
    if (change.file === 'DECISIONS.md') {
      for (const s of parseMemory(change.after).sections) {
        if (s.body.length > limit + 2) warnings.push(`DECISIONS.md: la voce "${s.title}" supera le ${limit} righe`);
      }
    } else if (change.after.split('\n').length - 1 > limit) {
      warnings.push(`${change.file} supera le ${limit} righe indicative: va accorciato o compattato`);
    }
  }

  let commit: ApplyReport['commit'] = null;
  if (!options.dryRun && options.commit) {
    if (memory.mode === 'public') commit = commitMemory(root, options.commit);
    else warnings.push('modalità private: la memoria sta fuori dal repo, nessun commit');
  }

  const status = options.dryRun ? null : getStatus(options).memory;
  // Le sessioni chiuse senza wrap i cui commit sono ora nel diario non vanno più segnalate.
  if (status) pruneUnwrapped(memory.config.id, root, status.pending_commits);
  if (status) {
    for (const b of status.broken_refs) warnings.push(`${b.file} cita un file che non esiste: ${b.ref}`);
  }
  return { ...result, dry_run: !!options.dryRun, diff, warnings, commit, pending_commits: status?.pending_commits.length ?? 0 };
}

export function printApply(r: ApplyReport): void {
  if (r.dry_run) console.log(pc.yellow('Prova (--dry-run): nessun file è stato scritto.\n'));
  if (r.diff) console.log(r.diff);
  console.log(pc.bold(`Operazioni applicate: ${r.applied.length}`));
  for (const a of r.applied) console.log(`  ${pc.green('✓')} ${a.op} ${a.file}${a.id ? `#${a.id}` : ''}`);
  if (r.rejected.length) {
    console.log(pc.bold(pc.red(`Operazioni scartate: ${r.rejected.length}`)));
    for (const x of r.rejected) console.log(`  ${pc.red('✗')} n. ${x.index + 1} (${x.op}): ${x.reason}`);
  }
  for (const red of r.redactions) console.log(pc.yellow(`  ! operazione n. ${red.index + 1}: oscurato ${red.found.join(', ')}`));
  for (const w of r.warnings) console.log(pc.yellow(`  ! ${w}`));
  if (r.commit) console.log(r.commit.committed ? `Commit della memoria: ${r.commit.hash}` : 'Nessuna modifica da committare.');
  if (!r.dry_run) console.log(`Commit ancora da coprire: ${r.pending_commits}`);
}
