import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runApply } from '../src/commands/apply.js';
import { runCheck } from '../src/commands/check.js';
import { contextBootstrap, contextWrap } from '../src/commands/context.js';
import { runInit } from '../src/commands/init.js';
import { commitStamp, runStamp } from '../src/commands/misc.js';
import { getStatus } from '../src/commands/status.js';
import { buildTour } from '../src/commands/tour.js';
import { parseMemory } from '../src/memory/sections.js';
import { TODAY, commit, makeRepo, read, seedMemory, sh, useSandbox, write } from './helpers.js';

const box = useSandbox();
const target = () => ({ cwd: box.repo });
const opsFile = (ops: unknown[]) => {
  const file = path.join(box.dir, 'ops.json');
  fs.writeFileSync(file, JSON.stringify(ops));
  return file;
};

describe('status', () => {
  it('senza memoria lo dice', () => {
    commit(box.repo, 'primo', { 'src/a.js': 'a' });
    expect(getStatus(target()).memory).toBeNull();
  });

  it('conta i commit da coprire ed esclude quelli della sola memoria', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    expect(getStatus(target()).memory?.pending_commits).toHaveLength(0);
    commit(box.repo, 'secondo', { 'src/b.js': 'b' });
    write(box.repo, 'src/c.js', 'c');
    const m = getStatus(target()).memory!;
    expect(m.pending_commits.map((c) => c.subject)).toEqual(['secondo']);
    expect(m.uncommitted_files).toBe(1);
    expect(m.coverage_basis).toBe('commit');
    expect(m.id).toBe('154159'); // un id di sole cifre resta testo
  });

  it('se la storia viene riscritta ripiega sulla data della voce', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    sh(box.repo, 'commit', '-q', '--amend', '-m', '[pullmino] riscritto');
    sh(box.repo, 'reset', '-q', '--soft', 'HEAD~1');
    sh(box.repo, 'commit', '-q', '--amend', '-m', 'primo riscritto con la memoria');
    const m = getStatus(target()).memory!;
    expect(m.coverage_basis).toBe('data');
    expect(m.pending_commits.length).toBeGreaterThan(0);
  });

  it('segnala file citati rotti, non versionati e sezioni modificate a mano', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    runStamp(target());
    write(box.repo, 'NOTE.md', 'note');
    const next = read(box.repo, '.pullmino/NEXT.md').replace("All'inizio.", 'Vedi `src/sparito.js` e `NOTE.md`.');
    write(box.repo, '.pullmino/NEXT.md', next);
    const m = getStatus(target()).memory!;
    expect(m.broken_refs).toEqual([{ file: 'NEXT.md', ref: 'src/sparito.js' }]);
    expect(m.untracked_refs).toEqual([{ file: 'NEXT.md', ref: 'NOTE.md' }]);
    expect(m.protected_sections).toEqual([{ file: 'NEXT.md', id: 'punto', reason: 'edited' }]);
    expect(m.unstamped_sections).toBe(0);
  });

  it('non segnala i file spariti citati nel diario: le voci vecchie sono storia', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const journal = read(box.repo, '.pullmino/JOURNAL.md');
    write(box.repo, '.pullmino/JOURNAL.md', `${journal}- Rimosso \`src/sparito.js\`.\n`);
    expect(read(box.repo, '.pullmino/JOURNAL.md')).toContain('`src/sparito.js`');
    expect(getStatus(target()).memory!.broken_refs).toEqual([]);
  });
});

describe('init', () => {
  it('modalità public: config nel repo, registro aggiornato, sezione nel CLAUDE.md una sola volta', () => {
    commit(box.repo, 'primo', { 'package.json': '{"name":"@io/mio-progetto","description":"Una prova"}', 'CLAUDE.md': '# Regole\n' });
    const r = runInit({ ...target(), claudeMd: true, templates: true });
    expect(r.config.name).toBe('mio-progetto');
    expect(r.config.description).toBe('Una prova');
    expect(r.memory_dir).toBe(path.join(box.repo, '.pullmino'));
    expect(r.files_written).toHaveLength(7);
    expect(read(box.repo, 'CLAUDE.md')).toContain('# Regole\n\n## Memoria del progetto (PullMino)');
    expect(getStatus(target()).memory?.mode).toBe('public');
    expect(() => runInit(target())).toThrow(/ha già una memoria/);
    expect(JSON.parse(read(box.home, 'projects.json'))).toHaveLength(1);
  });

  it('modalità private: niente nel repo, memoria nel vault trovata tramite il registro', () => {
    commit(box.repo, 'primo', { 'src/a.js': 'a' });
    const r = runInit({ ...target(), mode: 'private', name: 'segreto', claudeMd: true });
    expect(fs.existsSync(path.join(box.repo, '.pullmino'))).toBe(false);
    expect(r.memory_dir).toBe(path.join(box.home, 'vault', r.config.id));
    expect(read(box.repo, 'CLAUDE.md')).toContain('/pullmino-tour --short');
    expect(read(box.repo, 'CLAUDE.md')).not.toContain(box.home);
    const m = getStatus(target()).memory!;
    expect(m.mode).toBe('private');
    expect(getStatus({ project: 'segreto' }).root).toBe(box.repo);
  });

  it('rifiuta un nome già usato da un altro progetto', () => {
    commit(box.repo, 'primo', { 'src/a.js': 'a' });
    runInit({ ...target(), name: 'doppio' });
    const other = makeRepo(box.dir, 'altro');
    commit(other, 'primo', { 'x.js': 'x' });
    expect(() => runInit({ cwd: other, name: 'doppio' })).toThrow(/già usato/);
    expect(fs.existsSync(path.join(other, '.pullmino'))).toBe(false);
  });
});

describe('apply', () => {
  it('scrive la memoria e fa un solo commit [pullmino] con i soli file di memoria', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const work = commit(box.repo, 'lavoro', { 'src/b.js': 'b' });
    write(box.repo, 'src/in-corso.js', 'non committato');
    sh(box.repo, 'add', 'src/in-corso.js');
    const r = runApply({
      ...target(),
      today: TODAY,
      input: opsFile([
        { op: 'journal-add', title: 'Aggiunto b', content: '- Creato `src/b.js`.', source: 'sessione' },
        { op: 'replace', file: 'NEXT.md', id: 'punto', content: 'Fatto b.' },
      ]),
      commit: 'wrap: aggiunto b',
    });
    expect(r.rejected).toHaveLength(0);
    expect(r.commit?.committed).toBe(true);
    expect(r.pending_commits).toBe(0);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] wrap: aggiunto b');
    expect(sh(box.repo, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort()).toEqual(['.pullmino/JOURNAL.md', '.pullmino/NEXT.md']);
    // il lavoro dell'utente in attesa di commit resta dov'era
    expect(sh(box.repo, 'status', '--porcelain')).toBe('A  src/in-corso.js');
    expect(parseMemory(read(box.repo, '.pullmino/JOURNAL.md')).sections[0]?.attrs.head).toBe(work);
  });

  it('senza autore git scrive la memoria ma rifiuta il commit con un messaggio chiaro', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    sh(box.repo, 'config', 'user.name', '');
    const env = { ...process.env };
    process.env.GIT_CONFIG_GLOBAL = '/dev/null';
    process.env.GIT_CONFIG_SYSTEM = '/dev/null';
    try {
      expect(() =>
        runApply({ ...target(), input: opsFile([{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'x' }]), commit: 'wrap' }),
      ).toThrow(/autore git non configurato/);
    } finally {
      process.env = env;
    }
    expect(read(box.repo, '.pullmino/NEXT.md')).toContain('\nx\n');
  });

  it('--dry-run mostra il diff e non scrive; avvisa sui file troppo lunghi', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const before = read(box.repo, '.pullmino/NEXT.md');
    const long = Array.from({ length: 80 }, (_, i) => `- riga ${i}`).join('\n');
    const r = runApply({ ...target(), dryRun: true, input: opsFile([{ op: 'replace', file: 'NEXT.md', id: 'da-fare', content: long }]) });
    expect(r.diff).toContain('+- riga 79');
    expect(r.warnings.join(' ')).toContain('NEXT.md supera');
    expect(read(box.repo, '.pullmino/NEXT.md')).toBe(before);
  });

  it('in modalità private non committa nulla nel repo', () => {
    commit(box.repo, 'primo', { 'src/a.js': 'a' });
    runInit({ ...target(), mode: 'private', name: 'priv' });
    const r = runApply({ ...target(), input: opsFile([{ op: 'create', file: 'NEXT.md', content: '# x\n\n## P\n<!-- pm:id=p -->\nciao\n' }]), commit: 'bootstrap' });
    expect(r.commit).toBeNull();
    expect(sh(box.repo, 'log', '--oneline').split('\n')).toHaveLength(1);
    expect(sh(box.repo, 'status', '--porcelain')).toBe('');
  });
});

describe('stamp --commit', () => {
  it('committa solo la memoria, con un commit [pullmino] che non resta da coprire', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    write(box.repo, 'src/a.js', 'lavoro in corso');
    expect(runStamp(target()).length).toBeGreaterThan(0);
    const first = commitStamp(target());
    expect(first?.committed).toBe(true);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] stamp: hash aggiunti alle sezioni');
    expect(sh(box.repo, 'status', '--porcelain')).toBe('M src/a.js');
    const m = getStatus(target()).memory!;
    expect(m.pending_commits).toEqual([]);
    expect(m.unstamped_sections).toBe(0);
    expect(commitStamp(target())).toEqual({ committed: false, hash: null });
  });

  it('senza hash nuovi il titolo non parla di stamp, e si può indicare a mano', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    runStamp(target());
    commitStamp(target());
    const next = path.join(box.repo, '.pullmino', 'NEXT.md');
    fs.appendFileSync(next, '\nuna riga in più\n');
    expect(runStamp(target())).toEqual([]);
    expect(commitStamp(target())?.committed).toBe(true);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] memoria aggiornata');
    fs.appendFileSync(next, '\nun\'altra riga\n');
    expect(commitStamp(target(), 'prove sul campo annotate')?.committed).toBe(true);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] prove sul campo annotate');
  });

  it('uno stamp fatto prima e non committato tiene il titolo dello stamp', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    expect(runStamp(target()).length).toBeGreaterThan(0);
    expect(runStamp(target())).toEqual([]);
    expect(commitStamp(target())?.committed).toBe(true);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] stamp: hash aggiunti alle sezioni');
  });
});

describe('check', () => {
  it('memoria sana: nessun errore', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    runStamp(target());
    sh(box.repo, 'commit', '-q', '-am', '[pullmino] stamp');
    const r = runCheck({ ...target(), today: '2026-11-15' });
    expect(r.ok).toBe(true);
    expect(r.findings).toEqual([]);
  });

  it('trova riferimenti rotti, id duplicati, segreti e file mancanti', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head, {
      'HOTSPOTS.md': '# Zone\n\n## A\n<!-- pm:id=a -->\nVedi `src/sparito.js`. token=abcdefgh12345678\n\n## B\n<!-- pm:id=a -->\nDoppio.\n',
    });
    fs.rmSync(path.join(box.repo, '.pullmino/DECISIONS.md'));
    const r = runCheck({ ...target(), today: '2026-11-15' });
    expect(r.ok).toBe(false);
    expect(r.findings.filter((f) => f.level === 'errore').map((f) => f.code).sort()).toEqual(['file-mancante', 'id-duplicato', 'riferimento-rotto', 'segreto']);
  });

  it('segnala le sezioni invecchiate e il diario vecchio', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    for (let i = 0; i < 3; i++) commit(box.repo, `modifica ${i}`, { 'src/a.js': `a${i}` });
    const codes = runCheck({ ...target(), stale: 3, today: '2027-06-01' }).findings.map((f) => f.code);
    expect(codes).toContain('invecchiata');
    expect(codes).toContain('diario-vecchio');
    expect(codes).toContain('memoria-indietro');
  });
});

describe('tour', () => {
  it('compone il briefing dalla memoria e registra la visita', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const first = buildTour(target());
    expect(first.parts.map((p) => p.key)).toEqual(['in-breve', 'come-e-fatto', 'dove-eri-rimasto', 'cosa-e-cambiato', 'attenzione', 'da-leggere']);
    expect(first.parts[0]?.markdown).toContain('Un progetto di prova.');
    expect(first.parts[3]?.markdown).toContain('primo tour');
    expect(first.parts[4]?.markdown).toContain('non romperlo');
    expect(first.state).toEqual(["Memoria aggiornata all'ultimo commit."]);
    commit(box.repo, 'novità', { 'src/b.js': 'b' });
    const second = buildTour({ ...target(), noRecord: true });
    expect(second.parts[3]?.markdown).toContain('novità');
    expect(second.state[0]).toContain('1 commit non sono ancora nella memoria');
  });

  it('--short mostra solo "in breve" e "dove eri rimasto"; non modifica la memoria', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const tour = buildTour({ ...target(), short: true });
    expect(tour.parts.map((p) => p.key)).toEqual(['in-breve', 'dove-eri-rimasto']);
    expect(sh(box.repo, 'status', '--porcelain')).toBe('');
  });
});

describe('context', () => {
  it('wrap: mostra i diff utili, riassume lockfile, salta i file di segreti e oscura i segreti', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a\n' });
    seedMemory(box.repo, head);
    commit(box.repo, 'lavoro', {
      'src/a.js': 'a\nconst API_KEY = "sk-ant-abcdefghijklmnopqrstuvwxyz";\n',
      'package-lock.json': '{"x":1}\n',
      '.env': 'DB_PASSWORD=supersegreto123\n',
      'logo.png': '\u0000\u0001binario',
    });
    write(box.repo, 'src/nuovo.js', 'non tracciato');
    const text = contextWrap(target());
    expect(text).toContain('## Commit da coprire (1)');
    expect(text).toContain('### src/a.js');
    expect(text).toContain('[REDACTED]');
    expect(text).not.toContain('sk-ant-abcdef');
    expect(text).not.toContain('supersegreto123');
    expect(text).toMatch(/`package-lock\.json`.*contenuto omesso/);
    expect(text).toMatch(/`\.env`.*può contenere segreti/);
    expect(text).not.toContain('### package-lock.json');
    expect(text).toContain('`src/nuovo.js` (nuovo, non tracciato)');
  });

  it('wrap: tronca i diff troppo lunghi', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a\n' });
    seedMemory(box.repo, head);
    commit(box.repo, 'tanto', { 'src/grande.js': Array.from({ length: 500 }, (_, i) => `riga ${i}`).join('\n') });
    const text = contextWrap({ ...target(), maxLinesPerFile: 50 });
    expect(text).toMatch(/righe di diff omesse/);
    expect(text).not.toContain('riga 400');
  });

  it('bootstrap: raccoglie struttura, storia, TODO e trascrizioni', () => {
    commit(box.repo, 'primo', { 'package.json': '{"name":"x"}', 'src/a.js': '// TODO: sistemare\n', 'README.md': '# x' });
    commit(box.repo, 'secondo', { 'src/a.js': '// TODO: sistemare\nx\n' });
    const dir = path.join(box.dir, 'claude-projects', box.repo.replace(/[^a-zA-Z0-9]/g, '-'));
    write(dir, 's1.jsonl', JSON.stringify({ type: 'user', origin: { kind: 'human' }, timestamp: '2026-01-01T00:00:00Z', message: { content: 'voglio un login' } }) + '\n');
    const text = contextBootstrap(target());
    expect(text).toContain('`package.json`');
    expect(text).toContain('`README.md`');
    expect(text).toContain('`src/a.js` 2');
    expect(text).toMatch(/src\/a\.js:1:.*TODO/);
    expect(text).toMatch(/- \w+ \d{4}-\d{2}-\d{2} primo\n- \w+ \d{4}-\d{2}-\d{2} secondo/);
    expect(text).toContain('s1.jsonl');
  });
});
