import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runApply } from '../src/commands/apply.js';
import { contextWrap } from '../src/commands/context.js';
import { compactableMonths, decisionHints, nextDecisionId } from '../src/commands/hints.js';
import { installHooks, runHook } from '../src/commands/hook.js';
import { getStatus } from '../src/commands/status.js';
import { buildTour } from '../src/commands/tour.js';
import { runAutoWrap } from '../src/commands/wrap.js';
import { loadMemoryFiles } from '../src/memory/load.js';
import { applyOps } from '../src/memory/ops.js';
import { parseMemory } from '../src/memory/sections.js';
import { commit, read, seedMemory, sh, useSandbox, write } from './helpers.js';

const box = useSandbox();
const target = () => ({ cwd: box.repo });
const hookInput = (session: string) => JSON.stringify({ session_id: session, cwd: box.repo, hook_event_name: 'x' });
const apply = (yaml: string, extra: Record<string, unknown> = {}) => {
  const file = path.join(box.dir, 'ops.yml');
  fs.writeFileSync(file, yaml);
  return runApply({ ...target(), input: file, ...extra });
};

describe('hook di sessione', () => {
  it('una sessione chiusa con commit e senza wrap viene segnalata, e un wrap successivo la recupera', () => {
    seedMemory(box.repo, commit(box.repo, 'primo', { 'src/a.js': 'a' }));
    expect(runHook('session-start', hookInput('s1'))).toBe('');
    const made = commit(box.repo, 'lavoro', { 'src/b.js': 'b' });
    runHook('session-end', hookInput('s1'));

    const m = getStatus(target()).memory!;
    expect(m.unwrapped_sessions).toHaveLength(1);
    expect(m.unwrapped_sessions[0]).toMatchObject({ session_id: 's1', to: made, commits: 1 });
    expect(buildTour({ ...target(), noRecord: true }).state.join(' ')).toContain('chiusa senza wrap');

    // La sessione successiva lo viene a sapere dal contesto aggiunto all'avvio.
    const hello = runHook('session-start', hookInput('s2'));
    expect(hello).toContain('Una sessione precedente è stata chiusa senza /pullmino-wrap');
    expect(hello).toContain('1 commit');

    apply('- op: journal-add\n  title: Recupero\n  source: ricostruito\n  content: "- Aggiunto `src/b.js`."\n', { today: '2026-11-20' });
    expect(getStatus(target()).memory!.unwrapped_sessions).toEqual([]);
    const state = JSON.parse(read(box.home, 'local/154159.json')) as { unwrapped: unknown[]; sessions: Record<string, unknown> };
    expect(state.unwrapped).toEqual([]);
    expect(Object.keys(state.sessions)).toEqual(['s2']);
  });

  it('non segnala le sessioni senza commit né quelle chiuse dopo il wrap', () => {
    seedMemory(box.repo, commit(box.repo, 'primo', { 'src/a.js': 'a' }));
    runHook('session-start', hookInput('s1'));
    runHook('session-end', hookInput('s1'));
    runHook('session-start', hookInput('s2'));
    commit(box.repo, 'lavoro', { 'src/b.js': 'b' });
    apply('- op: journal-add\n  title: Lavoro\n  source: sessione\n  content: "- Aggiunto `src/b.js`."\n', { commit: 'wrap', today: '2026-11-20' });
    runHook('session-end', hookInput('s2'));
    expect(getStatus(target()).memory!.unwrapped_sessions).toEqual([]);
  });

  it('una ripresa della sessione non sposta il suo inizio', () => {
    const first = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, first);
    runHook('session-start', hookInput('s1'));
    commit(box.repo, 'lavoro', { 'src/b.js': 'b' });
    runHook('session-start', hookInput('s1'));
    expect(getStatus({ ...target(), session: 's1' }).memory!.current_session?.head).toBe(sh(box.repo, 'rev-parse', '--short', 'HEAD~1'));
  });

  it('esce in silenzio fuori da un repo, senza memoria o con input malformato', () => {
    expect(runHook('session-start', 'non è json')).toBe('');
    expect(runHook('session-end', JSON.stringify({ session_id: 's', cwd: box.dir }))).toBe('');
    commit(box.repo, 'primo', { 'src/a.js': 'a' });
    expect(runHook('session-start', hookInput('s1'))).toBe('');
    expect(fs.existsSync(path.join(box.home, 'local'))).toBe(false);
  });

  it('install-hooks aggiunge gli hook una volta sola e non tocca il resto', () => {
    const file = path.join(box.dir, 'claude', 'settings.json');
    write(box.dir, 'claude/settings.json', JSON.stringify({ model: 'x', hooks: { SessionEnd: [{ hooks: [{ type: 'command', command: 'altro' }] }] } }));
    expect(installHooks(file)).toMatchObject({ changed: true, events: ['SessionStart', 'SessionEnd'] });
    expect(installHooks(file).changed).toBe(false);
    const settings = JSON.parse(fs.readFileSync(file, 'utf8')) as { model: string; hooks: Record<string, { hooks: { command: string }[] }[]> };
    expect(settings.model).toBe('x');
    expect(settings.hooks.SessionEnd?.map((g) => g.hooks[0]?.command)).toEqual(['altro', 'pullmino hook session-end']);
    expect(settings.hooks.SessionStart?.[0]?.hooks[0]?.command).toBe('pullmino hook session-start');

    expect(installHooks(file, { remove: true }).changed).toBe(true);
    const after = JSON.parse(fs.readFileSync(file, 'utf8')) as { hooks: Record<string, unknown[]> };
    expect(after.hooks).toEqual({ SessionEnd: [{ hooks: [{ type: 'command', command: 'altro' }] }] });
    expect(installHooks(path.join(box.dir, 'nuovo', 'settings.json')).changed).toBe(true);
  });
});

describe('contesto del wrap', () => {
  it('separa i commit della sessione da quelli fatti fuori', () => {
    seedMemory(box.repo, commit(box.repo, 'primo', { 'src/a.js': 'a' }));
    write(box.repo, 'src/fuori.js', 'fuori');
    sh(box.repo, 'add', '-A');
    sh(box.repo, 'commit', '-q', '-m', 'fatto altrove', '-m', 'Spiegazione nel corpo del messaggio.');
    runHook('session-start', hookInput('s1'));
    commit(box.repo, 'fatto qui', { 'src/dentro.js': 'dentro' });

    const text = contextWrap({ ...target(), session: 's1' });
    expect(text).toContain('## Commit da coprire (2)');
    const [own = '', outside = ''] = text.split('### Fatti fuori da questa sessione (1)');
    expect(own).toContain('### Di questa sessione (1)');
    expect(own).toContain('fatto qui');
    expect(own).not.toContain('fatto altrove');
    expect(outside).toContain('fatto altrove');
    expect(outside).toContain('> Spiegazione nel corpo del messaggio.');
    expect(outside).toContain('provenienza `ricostruito`');
    const diffs = text.split('## Modifiche dei commit di questa sessione');
    expect(diffs[0]).toContain('### src/fuori.js');
    expect(diffs[0]).not.toContain('### src/dentro.js');
    expect(diffs[1]).toContain('### src/dentro.js');

    // Senza l'inizio della sessione non si può dividere: lo si dice.
    const unknown = contextWrap({ ...target(), session: 'mai-vista' });
    expect(unknown).toContain("L'inizio di questa sessione non è noto");
    expect(unknown).toContain('fatto altrove');
    expect(unknown).toContain('> Spiegazione nel corpo del messaggio.');
  });

  it('segnala i cambiamenti che di solito nascondono una decisione', () => {
    const base = commit(box.repo, 'primo', {
      'package.json': JSON.stringify({ dependencies: { express: '1', lodash: '1' } }),
      'requirements.txt': 'flask==3.0\n# commento\nrequests>=2\n',
      'legacy/old.js': 'x',
      'legacy/sub/older.js': 'x',
      'src/a.js': 'a',
    });
    seedMemory(box.repo, base);
    fs.rmSync(path.join(box.repo, 'legacy'), { recursive: true });
    commit(box.repo, 'Sostituito express con hono', {
      'package.json': JSON.stringify({ dependencies: { hono: '4', lodash: '1' }, devDependencies: { vitest: '1' } }),
      'requirements.txt': 'flask==3.0\nhttpx\n',
      'db/migrations/001_init.sql': 'create table t(id int);',
      'deploy/app.service': '[Unit]',
    });
    write(box.repo, 'src/dashboard/index.js', 'non ancora committato');

    const status = getStatus(target()).memory!;
    const hints = decisionHints(box.repo, base, status.pending_commits).join('\n');
    expect(hints).toContain('Dipendenze aggiunte in `package.json`: hono, vitest.');
    expect(hints).toContain('Dipendenze tolte da `package.json`: express.');
    expect(hints).toContain('Dipendenze aggiunte in `requirements.txt`: httpx.');
    expect(hints).toContain('Dipendenze tolte da `requirements.txt`: requests.');
    expect(hints).toContain('Schema dei dati: nuovi file `db/migrations/001_init.sql`.');
    expect(hints).toContain('`deploy/app.service`');
    expect(hints).toContain('Cartelle rimosse: legacy/.');
    expect(hints).not.toContain('legacy/sub');
    expect(hints).toMatch(/Cartelle nuove: .*`src\/dashboard\/`/);
    expect(hints).toMatch(/Cartelle nuove: .*`db\/`/);
    expect(hints).toContain('parla di una sostituzione o di una rinuncia: «Sostituito express con hono»');

    const text = contextWrap(target());
    expect(text).toContain('## Possibili decisioni da registrare');
    expect(text).toContain('Prossimo id libero: `d-002`');
  });

  it('senza cambiamenti rilevanti non inventa indizi', () => {
    const base = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, base);
    commit(box.repo, 'ritocco', { 'src/a.js': 'aa' });
    expect(decisionHints(box.repo, base, getStatus(target()).memory!.pending_commits)).toEqual([]);
    expect(nextDecisionId(undefined)).toBe('d-001');
  });
});

describe('compattazione del diario', () => {
  const ctx = (today: string) => ({ memoryDir: path.join(box.dir, 'mem'), head: 'abc1234', today });
  const journal = () => parseMemory(read(path.join(box.dir, 'mem'), 'JOURNAL.md')).sections;
  const seed = () =>
    applyOps(ctx('2026-11-14'), [
      {
        op: 'create',
        file: 'JOURNAL.md',
        content:
          '# Diario\n\n## 2026-11-10 · Recente\n<!-- pm:entry head=h5 source=sessione -->\n- cinque\n\n## 2026-08-20 · Fine agosto\n<!-- pm:entry head=h4 source=sessione -->\n- quattro\n\n## 2026-08-03 · Inizio agosto\n<!-- pm:entry head=h3 source=ricostruito -->\n- tre\n\n## 2026-07-15 · Luglio\n<!-- pm:entry head=h2 source=utente -->\n- due\n',
      },
    ]);

  it('riassume un mese in una voce, con la provenienza meno affidabile e l’HEAD più recente', () => {
    seed();
    const r = applyOps(ctx('2026-11-14'), [{ op: 'journal-compact', month: '2026-08', content: '- Agosto: tre e quattro.' }]);
    expect(r.rejected).toEqual([]);
    const entries = journal();
    expect(entries.map((e) => e.title)).toEqual(['2026-11-10 · Recente', '2026-08-20 · Riassunto di agosto 2026', '2026-07-15 · Luglio']);
    expect(entries[1]?.attrs).toMatchObject({ head: 'h4', source: 'ricostruito', compacted: '2' });
    expect(entries[1]?.attrs.hash).toMatch(/^[0-9a-f]{8}$/);
  });

  it('rifiuta i mesi recenti, quelli con una sola voce e le voci modificate a mano', () => {
    seed();
    const one = applyOps(ctx('2026-11-14'), [{ op: 'journal-compact', month: '2026-07', content: '- x' }]);
    expect(one.rejected[0]?.reason).toContain('niente da compattare');
    const recent = applyOps(ctx('2026-09-15'), [{ op: 'journal-compact', month: '2026-08', content: '- x' }]);
    expect(recent.rejected[0]?.reason).toContain('più recenti di 60 giorni');

    const file = path.join(box.dir, 'mem', 'JOURNAL.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('- tre', '- tre, corretto a mano'));
    const edited = applyOps(ctx('2026-11-14'), [{ op: 'journal-compact', month: '2026-08', content: '- x' }]);
    expect(edited.rejected[0]?.reason).toContain('modificata a mano');
    expect(journal()).toHaveLength(4);
    expect(applyOps(ctx('2026-11-14'), [{ op: 'journal-compact', month: '2026-08', content: '- x' }], { force: ['journal'] }).rejected).toEqual([]);
  });

  it('indica quali mesi si possono compattare', () => {
    seed();
    const loaded = loadMemoryFiles(path.join(box.dir, 'mem')).get('JOURNAL.md');
    expect(compactableMonths(loaded, '2026-11-14')).toEqual([{ month: '2026-08', entries: ['2026-08-20 · Fine agosto', '2026-08-03 · Inizio agosto'] }]);
    expect(compactableMonths(loaded, '2026-09-15')).toEqual([]);
  });
});

describe('wrap non interattivo', () => {
  it('non parte se non c’è nulla da coprire', () => {
    seedMemory(box.repo, commit(box.repo, 'primo', { 'src/a.js': 'a' }));
    const r = runAutoWrap({ ...target(), run: () => { throw new Error('non doveva partire'); } });
    expect(r.skipped).toContain('nessun commit da coprire');
  });

  it('lancia claude con i soli permessi che servono e pulisce la cartella temporanea', () => {
    seedMemory(box.repo, commit(box.repo, 'primo', { 'src/a.js': 'a' }));
    commit(box.repo, 'lavoro', { 'src/b.js': 'b' });
    const dry = runAutoWrap({ ...target(), dryRun: true });
    expect(dry.command.slice(0, 2)).toEqual(['claude', '-p']);
    expect(dry.command.join(' ')).toContain('/pullmino-wrap --auto');
    expect(dry.exit_code).toBeNull();

    let seen: { args: string[]; cwd: string; dirExisted: boolean } | null = null;
    const r = runAutoWrap({
      ...target(),
      run: (_command, args, cwd) => {
        const dir = args[args.indexOf('--add-dir') + 1] ?? '';
        seen = { args, cwd, dirExisted: fs.existsSync(dir) };
        return { status: 0, output: 'fatto' };
      },
    });
    const call = seen as unknown as { args: string[]; cwd: string; dirExisted: boolean };
    expect(call.cwd).toBe(box.repo);
    expect(call.dirExisted).toBe(true);
    expect(call.args).toContain('Bash(pullmino:*)');
    expect(call.args).not.toContain('--dangerously-skip-permissions');
    expect(fs.existsSync(r.ops_dir ?? '')).toBe(false);
    expect(r).toMatchObject({ exit_code: 0, output: 'fatto', pending_before: 1, pending_after: 1 });
  });
});
