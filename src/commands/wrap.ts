import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PullminoError } from '../core/errors.js';
import { requireMemory, type Target } from '../core/project.js';
import { getStatus } from './status.js';

export interface AutoWrapOptions extends Target {
  /** Shows the command without running it. */
  dryRun?: boolean;
  model?: string;
  /** Replaces running `claude` (used in the tests). */
  run?: (command: string, args: string[], cwd: string) => { status: number | null; output: string };
}

export interface AutoWrapReport {
  /** Why there was nothing to do, or null if the wrap started. */
  skipped: string | null;
  command: string[];
  ops_dir: string | null;
  exit_code: number | null;
  output: string;
  pending_before: number;
  pending_after: number;
}

/**
 * Catch-up wrap without an interactive session: runs `claude -p` with the skill in `--auto` mode.
 * The agent can only read, run `pullmino` and write the operations file in a temporary folder.
 * The memory is still written by `pullmino apply`, with all the guarantees.
 */
export function runAutoWrap(options: AutoWrapOptions = {}): AutoWrapReport {
  const { root } = requireMemory(options);
  const before = getStatus(options).memory;
  const pending = before?.pending_commits.length ?? 0;
  const report: AutoWrapReport = { skipped: null, command: [], ops_dir: null, exit_code: null, output: '', pending_before: pending, pending_after: pending };
  if (!pending) {
    report.skipped = 'no commits to cover: the memory is already up to date';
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
