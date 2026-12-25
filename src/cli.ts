import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Command } from 'commander';
import pc from 'picocolors';
import { MODES, readGlobalConfig, type Mode } from './core/config.js';
import { PullminoError } from './core/errors.js';
import { resolveRoot, type Target } from './core/project.js';
import { printApply, runApply } from './commands/apply.js';
import { printCheck, runCheck } from './commands/check.js';
import { contextBootstrap, contextWrap } from './commands/context.js';
import { HOOK_EVENTS, installHooks, runHook, type HookEvent } from './commands/hook.js';
import { detectDefaults, publicModeWarning, repoVisibility, runInit, type InitOptions } from './commands/init.js';
import { commitStamp, installSkills, runStamp } from './commands/misc.js';
import { listSessions, sessionUserMessages } from './commands/sessions.js';
import { getStatus, printStatus } from './commands/status.js';
import { buildTour, printTour, recordVisit } from './commands/tour.js';
import { runAutoWrap } from './commands/wrap.js';

const program = new Command();

program
  .name('pullmino')
  .description('The minibus that takes you back into your projects: a living memory of software projects.')
  .version('0.1.0')
  .option('-C, --cwd <path>', 'act on the repo at this path')
  .option('-p, --project <name>', 'act on the project with this name in the registry')
  .option('--json', 'JSON output');

const target = (): Target => {
  const o = program.opts<{ cwd?: string; project?: string }>();
  return { ...(o.cwd ? { cwd: o.cwd } : {}), ...(o.project ? { project: o.project } : {}) };
};
const wantsJson = () => !!program.opts<{ json?: boolean }>().json;
const json = (data: unknown) => console.log(JSON.stringify(data, null, 2));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

program
  .command('status')
  .description('state of the project memory: up to date or not, commits to cover, protected sections')
  .action(() => {
    const status = getStatus(target());
    if (wantsJson()) json(status);
    else printStatus(status);
  });

program
  .command('check')
  .description('checks the memory: format, referenced files, stale sections, secrets')
  .option('--stale <n>', "commits on a section's area beyond which it is considered stale", '10')
  .action((opts: { stale: string }) => {
    const report = runCheck({ ...target(), stale: Number(opts.stale) });
    if (wantsJson()) json(report);
    else printCheck(report);
    if (!report.ok) process.exitCode = 1;
  });

program
  .command('tour')
  .description('the re-entry tour: a briefing built from the memory, without an LLM')
  .option('--short', 'only "in short" and "where you left off"')
  .option('--since <date|commit>', 'count the changes from here instead of from the last tour')
  .option('--no-record', 'do not record the visit')
  .option('--record-only', 'record the visit without printing the briefing')
  .action((opts: { short?: boolean; since?: string; record: boolean; recordOnly?: boolean }) => {
    if (opts.recordOnly) return console.log(`Visit recorded: ${recordVisit(target())}`);
    const tour = buildTour({ ...target(), ...(opts.short ? { short: true } : {}), ...(opts.since ? { since: opts.since } : {}), noRecord: !opts.record });
    if (wantsJson()) json(tour);
    else printTour(tour);
  });

program
  .command('context <kind>')
  .description('prepares already-filtered data for the agent (kind: wrap | bootstrap)')
  .option('--max-lines <n>', 'maximum diff lines, in total', '2500')
  .option('--session <id>', 'id of the current Claude Code session (default: CLAUDE_CODE_SESSION_ID)')
  .action((kind: string, opts: { maxLines: string; session?: string }) => {
    const options = { ...target(), maxLinesTotal: Number(opts.maxLines), ...(opts.session ? { session: opts.session } : {}) };
    if (kind === 'wrap') process.stdout.write(contextWrap(options));
    else if (kind === 'bootstrap') process.stdout.write(contextBootstrap(options));
    else throw new PullminoError('unknown context kind: use "wrap" or "bootstrap".');
  });

program
  .command('apply [file]')
  .description('applies operations to the memory (YAML or JSON, from a file or standard input), with all the guarantees')
  .option('--dry-run', 'show the diff without writing')
  .option('--force <id...>', 'protected sections the user agreed to overwrite (id, FILE.md#id, journal)')
  .option('--allow-delete', "allow deletions (after the user's confirmation)")
  .option('--commit <title>', 'commit only the memory with a [pullmino] message (public mode)')
  .action((file: string | undefined, opts: { dryRun?: boolean; force?: string[]; allowDelete?: boolean; commit?: string }) => {
    const report = runApply({
      ...target(),
      ...(file ? { input: file } : {}),
      ...(opts.dryRun ? { dryRun: true } : {}),
      ...(opts.force ? { force: opts.force } : {}),
      ...(opts.allowDelete ? { allowDelete: true } : {}),
      ...(opts.commit ? { commit: opts.commit } : {}),
    });
    if (wantsJson()) json(report);
    else printApply(report);
    if (report.rejected.length) process.exitCode = 2;
  });

program
  .command('init')
  .description('creates the project memory (config and registry); /pullmino-bootstrap writes the content')
  .option('--name <name>')
  .option('--description <text>')
  .option('--language <code>', 'language of the memory (default: `language` in ~/.pullmino/config.yml, otherwise en)')
  .option('--deploy <where>', 'where it runs: vps, vercel, raspberry, local… (free text)')
  .option('--mode <mode>', 'public (memory in the repo, the default) | private (memory in ~/.pullmino/vault)')
  .option('--templates', 'also write the six files from the templates, to fill in by hand')
  .option('--claude-md', 'add the PullMino section to CLAUDE.md')
  .option('-y, --yes', 'no questions: use the detected values for anything missing')
  .action(async (opts: InitOptions & { yes?: boolean; mode?: string }) => {
    if (opts.mode && !MODES.includes(opts.mode as Mode)) throw new PullminoError('invalid mode: use "public" or "private".');
    const options: InitOptions = { ...target(), ...opts, ...(opts.mode ? { mode: opts.mode as Mode } : {}) };
    if (!opts.yes && process.stdin.isTTY && !wantsJson()) {
      const { input, select, confirm } = await import('@inquirer/prompts');
      const defaults = detectDefaults(resolveRoot(target()));
      options.name ??= await input({ message: 'Project name', default: defaults.name });
      options.description ??= await input({ message: 'One-line description', default: defaults.description ?? '' });
      options.deploy ??= await input({ message: 'Where it runs (vps, vercel, raspberry, local…)', default: defaults.deploy });
      options.language ??= await input({ message: 'Language of the memory (en, it…)', default: readGlobalConfig().language });
      options.mode ??= await select<Mode>({
        message: 'Where to keep the memory',
        default: repoVisibility(resolveRoot(target())) === 'public' ? 'private' : 'public',
        choices: [
          { value: 'public', name: 'public — in the repo, in .pullmino/ (for private repos)' },
          { value: 'private', name: 'private — outside the repo, in ~/.pullmino/vault (for public repos)' },
        ],
      });
      if (opts.claudeMd === undefined) options.claudeMd = await confirm({ message: 'Add the PullMino section to CLAUDE.md?', default: true });
    }
    const result = runInit(options);
    const warning = options.mode ? null : publicModeWarning(result.root);
    if (wantsJson()) return json({ ...result, ...(warning ? { warning } : {}) });
    console.log(`${pc.green('✓')} Memory created in ${result.memory_dir} (${result.config.memory.mode} mode, language ${result.config.language}, id ${result.config.id})`);
    console.log(`  Files written: ${result.files_written.join(', ')}`);
    if (result.claude_md !== 'not requested') console.log(`  Section in CLAUDE.md: ${result.claude_md}`);
    if (warning) console.log(`${pc.yellow('!')} ${warning}`);
    console.log('  Next step: /pullmino-bootstrap in Claude Code to write the content.');
  });

program
  .command('stamp')
  .description('adds the hash to the sections that have none (memories created before the CLI)')
  .option('--commit [title]', 'commit only the memory with a [pullmino] commit; without a title it picks one from the content')
  .action((opts: { commit?: boolean | string }) => {
    const report = runStamp(target());
    const commit = opts.commit ? commitStamp(target(), typeof opts.commit === 'string' ? opts.commit : undefined) : undefined;
    if (wantsJson()) return json(opts.commit ? { stamped: report, commit } : report);
    if (!report.length) console.log('Every section already has its hash.');
    for (const r of report) console.log(`${pc.green('✓')} ${r.file}: ${plural(r.stamped, 'section')}`);
    if (commit === null) console.log('Private mode: the memory is outside the repo, no commit.');
    else if (commit) console.log(commit.committed ? `Memory commit: ${commit.hash}` : 'Nothing to commit in the memory.');
    else if (report.length) console.log('The hashes are not committed: run again with --commit, or the next wrap will include them.');
  });

const sessions = program.command('sessions').description("the project's Claude Code session transcripts");
sessions
  .command('list', { isDefault: true })
  .description('lists the transcripts')
  .action(() => {
    const list = listSessions(resolveRoot(target()));
    if (wantsJson()) return json(list);
    if (!list.length) console.log('No transcripts found.');
    for (const s of list) console.log(`${s.date}  ${String(s.kb).padStart(6)} KB  ${s.file}`);
  });
sessions
  .command('show <file>')
  .description('the messages the user wrote in a transcript')
  .option('--max <chars>', 'character limit', '20000')
  .action((file: string, opts: { max: string }) => {
    console.log(sessionUserMessages(file, Number(opts.max)).join('\n\n'));
  });

program
  .command('install-skills')
  .description('links the PullMino skills into ~/.claude/skills')
  .action(() => {
    for (const s of installSkills()) console.log(`${pc.green('✓')} ${s.skill} → ${s.link}`);
  });

program
  .command('hook <event>')
  .description('run by the Claude Code hooks (event: session-start | session-end); reads the JSON from standard input')
  .action((event: string) => {
    // A hook must never disturb the session: even an unknown event exits silently.
    if (!HOOK_EVENTS.includes(event as HookEvent)) return;
    let input = '';
    try {
      input = fs.readFileSync(0, 'utf8');
    } catch {
      return;
    }
    process.stdout.write(runHook(event as HookEvent, input));
  });

program
  .command('install-hooks')
  .description('adds to the Claude Code settings the hooks that flag sessions closed without a wrap')
  .option('--settings <file>', 'settings file to change', path.join(os.homedir(), '.claude', 'settings.json'))
  .option('--remove', 'remove the PullMino hooks')
  .action((opts: { settings: string; remove?: boolean }) => {
    const result = installHooks(opts.settings, opts.remove ? { remove: true } : {});
    if (wantsJson()) return json(result);
    if (!result.changed) console.log(opts.remove ? 'The PullMino hooks were not installed.' : 'The PullMino hooks are already installed.');
    else console.log(`${pc.green('✓')} ${opts.remove ? 'Removed' : 'Added'} ${result.events.join(', ')} in ${result.file}. It applies from the next Claude Code sessions.`);
  });

program
  .command('wrap')
  .description('catch-up wrap without an interactive session: runs /pullmino-wrap --auto with `claude -p`')
  .requiredOption('--auto', 'confirms the non-interactive mode (inside Claude Code use /pullmino-wrap)')
  .option('--dry-run', 'show the command without running it')
  .option('--model <model>', 'model to use for the wrap')
  .action((opts: { dryRun?: boolean; model?: string }) => {
    const report = runAutoWrap({ ...target(), ...(opts.dryRun ? { dryRun: true } : {}), ...(opts.model ? { model: opts.model } : {}) });
    if (wantsJson()) return json(report);
    if (report.skipped) return console.log(`Nothing to do: ${report.skipped}.`);
    if (opts.dryRun) return console.log(report.command.map((a) => (/[\s*()]/.test(a) ? JSON.stringify(a) : a)).join(' '));
    if (report.output) console.log(report.output);
    const done = report.pending_after === 0;
    console.log((done ? pc.green : pc.yellow)(`Commits to cover: ${report.pending_before} → ${report.pending_after}`));
    if (!done || report.exit_code !== 0) process.exitCode = 1;
  });

program.parseAsync().catch((e: unknown) => {
  if (e instanceof PullminoError) {
    console.error(`${pc.red('pullmino:')} ${e.message}`);
    process.exit(e.exitCode);
  }
  throw e;
});
