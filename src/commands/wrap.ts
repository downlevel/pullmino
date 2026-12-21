import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PullminoError } from '../core/errors.js';
import { requireMemory, type Target } from '../core/project.js';
import { getStatus } from './status.js';

export interface AutoWrapOptions extends Target {
  /** Mostra il comando senza eseguirlo. */
  dryRun?: boolean;
  model?: string;
  /** Sostituisce l'esecuzione di `claude` (usato nei test). */
  run?: (command: string, args: string[], cwd: string) => { status: number | null; output: string };
}

export interface AutoWrapReport {
  /** Perché non c'è stato nulla da fare, oppure null se il wrap è partito. */
  skipped: string | null;
  command: string[];
  ops_dir: string | null;
  exit_code: number | null;
  output: string;
  pending_before: number;
  pending_after: number;
}

/**
 * Wrap di recupero senza una sessione interattiva: lancia `claude -p` con la skill in modalità `--auto`.
 * L'agente può solo leggere, eseguire `pullmino` e scrivere il file delle operazioni in una cartella temporanea.
 * Chi scrive la memoria resta `pullmino apply`, con tutte le garanzie.
 */
export function runAutoWrap(options: AutoWrapOptions = {}): AutoWrapReport {
  const { root } = requireMemory(options);
  const before = getStatus(options).memory;
  const pending = before?.pending_commits.length ?? 0;
  const report: AutoWrapReport = { skipped: null, command: [], ops_dir: null, exit_code: null, output: '', pending_before: pending, pending_after: pending };
  if (!pending) {
    report.skipped = 'nessun commit da coprire: la memoria è già aggiornata';
    return report;
  }

  const opsDir = options.dryRun ? path.join(os.tmpdir(), 'pullmino-wrap-XXXXXX') : fs.mkdtempSync(path.join(os.tmpdir(), 'pullmino-wrap-'));
  const prompt = `/pullmino-wrap --auto ${path.join(opsDir, 'ops.yml')}`;
  const args = [
    '-p', prompt,
    '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Bash(pullmino:*)', 'Read', 'Glob', 'Grep', 'Write',
    '--add-dir', opsDir,
    ...(options.model ? ['--model', options.model] : []),
  ];
  report.command = ['claude', ...args];
  report.ops_dir = opsDir;
  if (options.dryRun) return report;

  const run =
    options.run ??
    ((command, argv, cwd) => {
      const r = spawnSync(command, argv, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
      if (r.error) throw new PullminoError(`impossibile eseguire \`${command}\`: ${r.error.message}`);
      return { status: r.status, output: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() };
    });
  try {
    const result = run('claude', args, root);
    report.exit_code = result.status;
    report.output = result.output;
  } finally {
    fs.rmSync(opsDir, { recursive: true, force: true });
  }
  report.pending_after = getStatus(options).memory?.pending_commits.length ?? 0;
  return report;
}
