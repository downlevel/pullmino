import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Command } from 'commander';
import pc from 'picocolors';
import { MODES, type Mode } from './core/config.js';
import { PullminoError } from './core/errors.js';
import { resolveRoot, type Target } from './core/project.js';
import { printApply, runApply } from './commands/apply.js';
import { printCheck, runCheck } from './commands/check.js';
import { contextBootstrap, contextWrap } from './commands/context.js';
import { HOOK_EVENTS, installHooks, runHook, type HookEvent } from './commands/hook.js';
import { detectDefaults, runInit, type InitOptions } from './commands/init.js';
import { commitStamp, installSkills, runStamp } from './commands/misc.js';
import { listSessions, sessionUserMessages } from './commands/sessions.js';
import { getStatus, printStatus } from './commands/status.js';
import { buildTour, printTour, recordVisit } from './commands/tour.js';
import { runAutoWrap } from './commands/wrap.js';

const program = new Command();

program
  .name('pullmino')
  .description('Il pulmino che ti riporta dentro i tuoi progetti: memoria viva dei progetti software.')
  .version('0.1.0')
  .option('-C, --cwd <percorso>', 'agisce sul repo in questo percorso')
  .option('-p, --project <nome>', 'agisce sul progetto con questo nome nel registro')
  .option('--json', 'output in JSON');

const target = (): Target => {
  const o = program.opts<{ cwd?: string; project?: string }>();
  return { ...(o.cwd ? { cwd: o.cwd } : {}), ...(o.project ? { project: o.project } : {}) };
};
const wantsJson = () => !!program.opts<{ json?: boolean }>().json;
const json = (data: unknown) => console.log(JSON.stringify(data, null, 2));

program
  .command('status')
  .description('stato della memoria del progetto: aggiornata o no, commit da coprire, sezioni protette')
  .action(() => {
    const status = getStatus(target());
    if (wantsJson()) json(status);
    else printStatus(status);
  });

program
  .command('check')
  .description('verifica la memoria: formato, file citati, sezioni invecchiate, segreti')
  .option('--stale <n>', 'commit sull\'area di una sezione oltre i quali è considerata invecchiata', '10')
  .action((opts: { stale: string }) => {
    const report = runCheck({ ...target(), stale: Number(opts.stale) });
    if (wantsJson()) json(report);
    else printCheck(report);
    if (!report.ok) process.exitCode = 1;
  });

program
  .command('tour')
  .description('il giro di rientro: briefing composto dalla memoria, senza LLM')
  .option('--short', 'solo "in breve" e "dove eri rimasto"')
  .option('--since <data|commit>', 'conta i cambiamenti da qui invece che dall\'ultimo tour')
  .option('--no-record', 'non registra la visita')
  .option('--record-only', 'registra la visita senza stampare il briefing')
  .action((opts: { short?: boolean; since?: string; record: boolean; recordOnly?: boolean }) => {
    if (opts.recordOnly) return console.log(`Visita registrata: ${recordVisit(target())}`);
    const tour = buildTour({ ...target(), ...(opts.short ? { short: true } : {}), ...(opts.since ? { since: opts.since } : {}), noRecord: !opts.record });
    if (wantsJson()) json(tour);
    else printTour(tour);
  });

program
  .command('context <tipo>')
  .description('prepara per l\'agente i dati già filtrati (tipo: wrap | bootstrap)')
  .option('--max-lines <n>', 'righe di diff al massimo, in tutto', '2500')
  .option('--session <id>', 'id della sessione di Claude Code in corso (default: CLAUDE_CODE_SESSION_ID)')
  .action((tipo: string, opts: { maxLines: string; session?: string }) => {
    const options = { ...target(), maxLinesTotal: Number(opts.maxLines), ...(opts.session ? { session: opts.session } : {}) };
    if (tipo === 'wrap') process.stdout.write(contextWrap(options));
    else if (tipo === 'bootstrap') process.stdout.write(contextBootstrap(options));
    else throw new PullminoError('tipo di contesto sconosciuto: usa "wrap" oppure "bootstrap".');
  });

program
  .command('apply [file]')
  .description('applica alla memoria le operazioni (YAML o JSON, da file o da standard input), con tutte le garanzie')
  .option('--dry-run', 'mostra il diff senza scrivere')
  .option('--force <id...>', 'sezioni protette che l\'utente ha accettato di sovrascrivere (id, FILE.md#id, journal)')
  .option('--allow-delete', 'permette le eliminazioni (dopo la conferma dell\'utente)')
  .option('--commit <titolo>', 'committa la sola memoria con un messaggio [pullmino] (modalità public)')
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
  .description('crea la memoria del progetto (config e registro); i contenuti li scrive /pullmino-bootstrap')
  .option('--name <nome>')
  .option('--description <testo>')
  .option('--language <codice>', 'lingua della memoria', 'it')
  .option('--deploy <dove>', 'dove gira: vps, vercel, raspberry, locale… (testo libero)')
  .option('--mode <modalità>', 'public (memoria nel repo) | private (memoria in ~/.pullmino/vault)')
  .option('--templates', 'scrive anche i sei file dai modelli, da compilare a mano')
  .option('--claude-md', 'aggiunge la sezione PullMino al CLAUDE.md')
  .option('-y, --yes', 'nessuna domanda: usa i valori rilevati per ciò che manca')
  .action(async (opts: InitOptions & { yes?: boolean; mode?: string }) => {
    if (opts.mode && !MODES.includes(opts.mode as Mode)) throw new PullminoError('modalità non valida: usa "public" oppure "private".');
    const options: InitOptions = { ...target(), ...opts, ...(opts.mode ? { mode: opts.mode as Mode } : {}) };
    if (!opts.yes && process.stdin.isTTY && !wantsJson()) {
      const { input, select, confirm } = await import('@inquirer/prompts');
      const defaults = detectDefaults(resolveRoot(target()));
      options.name ??= await input({ message: 'Nome del progetto', default: defaults.name });
      options.description ??= await input({ message: 'Descrizione in una riga', default: defaults.description ?? '' });
      options.deploy ??= await input({ message: 'Dove gira (vps, vercel, raspberry, locale…)', default: defaults.deploy });
      options.mode ??= await select<Mode>({
        message: 'Dove tenere la memoria',
        choices: [
          { value: 'public', name: 'public — nel repo, in .pullmino/ (per repo privati)' },
          { value: 'private', name: 'private — fuori dal repo, in ~/.pullmino/vault (per repo pubblici)' },
        ],
      });
      if (opts.claudeMd === undefined) options.claudeMd = await confirm({ message: 'Aggiungo la sezione PullMino al CLAUDE.md?', default: true });
    }
    const result = runInit(options);
    if (wantsJson()) return json(result);
    console.log(`${pc.green('✓')} Memoria creata in ${result.memory_dir} (modalità ${result.config.memory.mode}, id ${result.config.id})`);
    console.log(`  File scritti: ${result.files_written.join(', ')}`);
    if (result.claude_md !== 'non richiesta') console.log(`  Sezione nel CLAUDE.md: ${result.claude_md}`);
    console.log('  Prossimo passo: /pullmino-bootstrap in Claude Code per scrivere i contenuti.');
  });

program
  .command('stamp')
  .description('aggiunge l\'hash alle sezioni che non ce l\'hanno (memorie create prima della CLI)')
  .option('--commit [titolo]', 'committa la sola memoria con un commit [pullmino]; senza titolo lo sceglie in base al contenuto')
  .action((opts: { commit?: boolean | string }) => {
    const report = runStamp(target());
    const commit = opts.commit ? commitStamp(target(), typeof opts.commit === 'string' ? opts.commit : undefined) : undefined;
    if (wantsJson()) return json(opts.commit ? { stamped: report, commit } : report);
    if (!report.length) console.log('Tutte le sezioni hanno già l\'hash.');
    for (const r of report) console.log(`${pc.green('✓')} ${r.file}: ${r.stamped} sezioni`);
    if (commit === null) console.log('Modalità private: la memoria sta fuori dal repo, nessun commit.');
    else if (commit) console.log(commit.committed ? `Commit della memoria: ${commit.hash}` : 'Niente da committare nella memoria.');
    else if (report.length) console.log('Gli hash non sono committati: ripeti con --commit, oppure li includerà il prossimo wrap.');
  });

const sessions = program.command('sessions').description('trascrizioni delle sessioni Claude Code del progetto');
sessions
  .command('list', { isDefault: true })
  .description('elenca le trascrizioni')
  .action(() => {
    const list = listSessions(resolveRoot(target()));
    if (wantsJson()) return json(list);
    if (!list.length) console.log('Nessuna trascrizione trovata.');
    for (const s of list) console.log(`${s.date}  ${String(s.kb).padStart(6)} KB  ${s.file}`);
  });
sessions
  .command('show <file>')
  .description('i messaggi scritti dall\'utente in una trascrizione')
  .option('--max <caratteri>', 'limite di caratteri', '20000')
  .action((file: string, opts: { max: string }) => {
    console.log(sessionUserMessages(file, Number(opts.max)).join('\n\n'));
  });

program
  .command('install-skills')
  .description('collega le skill di PullMino in ~/.claude/skills')
  .action(() => {
    for (const s of installSkills()) console.log(`${pc.green('✓')} ${s.skill} → ${s.link}`);
  });

program
  .command('hook <evento>')
  .description('eseguito dagli hook di Claude Code (evento: session-start | session-end); legge il JSON dallo standard input')
  .action((evento: string) => {
    // Un hook non deve mai disturbare la sessione: anche un evento sconosciuto esce in silenzio.
    if (!HOOK_EVENTS.includes(evento as HookEvent)) return;
    let input = '';
    try {
      input = fs.readFileSync(0, 'utf8');
    } catch {
      return;
    }
    process.stdout.write(runHook(evento as HookEvent, input));
  });

program
  .command('install-hooks')
  .description('aggiunge alle impostazioni di Claude Code gli hook che segnalano le sessioni chiuse senza wrap')
  .option('--settings <file>', 'file di impostazioni da modificare', path.join(os.homedir(), '.claude', 'settings.json'))
  .option('--remove', 'toglie gli hook di PullMino')
  .action((opts: { settings: string; remove?: boolean }) => {
    const result = installHooks(opts.settings, opts.remove ? { remove: true } : {});
    if (wantsJson()) return json(result);
    if (!result.changed) console.log(opts.remove ? 'Gli hook di PullMino non erano installati.' : 'Gli hook di PullMino sono già installati.');
    else console.log(`${pc.green('✓')} ${opts.remove ? 'Tolti' : 'Aggiunti'} ${result.events.join(', ')} in ${result.file}. Vale dalle prossime sessioni di Claude Code.`);
  });

program
  .command('wrap')
  .description('wrap di recupero senza sessione interattiva: lancia /pullmino-wrap --auto con `claude -p`')
  .requiredOption('--auto', 'conferma la modalità non interattiva (dentro Claude Code usa /pullmino-wrap)')
  .option('--dry-run', 'mostra il comando senza eseguirlo')
  .option('--model <modello>', 'modello da usare per il wrap')
  .action((opts: { dryRun?: boolean; model?: string }) => {
    const report = runAutoWrap({ ...target(), ...(opts.dryRun ? { dryRun: true } : {}), ...(opts.model ? { model: opts.model } : {}) });
    if (wantsJson()) return json(report);
    if (report.skipped) return console.log(`Niente da fare: ${report.skipped}.`);
    if (opts.dryRun) return console.log(report.command.map((a) => (/[\s*()]/.test(a) ? JSON.stringify(a) : a)).join(' '));
    if (report.output) console.log(report.output);
    const done = report.pending_after === 0;
    console.log((done ? pc.green : pc.yellow)(`Commit da coprire: ${report.pending_before} → ${report.pending_after}`));
    if (!done || report.exit_code !== 0) process.exitCode = 1;
  });

program.parseAsync().catch((e: unknown) => {
  if (e instanceof PullminoError) {
    console.error(`${pc.red('pullmino:')} ${e.message}`);
    process.exit(e.exitCode);
  }
  throw e;
});
