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
  it('says so when there is no memory', () => {
    commit(box.repo, 'first', { 'src/a.js': 'a' });
    expect(getStatus(target()).memory).toBeNull();
  });

  it('counts the commits to cover and leaves out those touching only the memory', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    expect(getStatus(target()).memory?.pending_commits).toHaveLength(0);
    commit(box.repo, 'second', { 'src/b.js': 'b' });
    write(box.repo, 'src/c.js', 'c');
    const m = getStatus(target()).memory!;
    expect(m.pending_commits.map((c) => c.subject)).toEqual(['second']);
    expect(m.uncommitted_files).toBe(1);
    expect(m.coverage_basis).toBe('commit');
    expect(m.id).toBe('154159'); // an all-digit id stays text
  });

  it("falls back on the entry's date if the history is rewritten", () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    sh(box.repo, 'commit', '-q', '--amend', '-m', '[pullmino] rewritten');
    sh(box.repo, 'reset', '-q', '--soft', 'HEAD~1');
    sh(box.repo, 'commit', '-q', '--amend', '-m', 'first rewritten with the memory');
    const m = getStatus(target()).memory!;
    expect(m.coverage_basis).toBe('date');
    expect(m.pending_commits.length).toBeGreaterThan(0);
  });

  it('reports broken and untracked referenced files and sections edited by hand', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    runStamp(target());
    write(box.repo, 'NOTE.md', 'note');
    const next = read(box.repo, '.pullmino/NEXT.md').replace('At the start.', 'See `src/gone.js` and `NOTE.md`.');
    write(box.repo, '.pullmino/NEXT.md', next);
    const m = getStatus(target()).memory!;
    expect(m.broken_refs).toEqual([{ file: 'NEXT.md', ref: 'src/gone.js' }]);
    expect(m.untracked_refs).toEqual([{ file: 'NEXT.md', ref: 'NOTE.md' }]);
    expect(m.protected_sections).toEqual([{ file: 'NEXT.md', id: 'punto', reason: 'edited' }]);
    expect(m.unstamped_sections).toBe(0);
  });

  it('does not report vanished files referenced in the journal: old entries are history', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const journal = read(box.repo, '.pullmino/JOURNAL.md');
    write(box.repo, '.pullmino/JOURNAL.md', `${journal}- Removed \`src/gone.js\`.\n`);
    expect(read(box.repo, '.pullmino/JOURNAL.md')).toContain('`src/gone.js`');
    expect(getStatus(target()).memory!.broken_refs).toEqual([]);
  });
});

describe('init', () => {
  it('public mode: config in the repo, registry updated, CLAUDE.md section only once', () => {
    commit(box.repo, 'first', { 'package.json': '{"name":"@me/my-project","description":"A trial"}', 'CLAUDE.md': '# Rules\n' });
    const r = runInit({ ...target(), claudeMd: true, templates: true });
    expect(r.config.name).toBe('my-project');
    expect(r.config.description).toBe('A trial');
    expect(r.config.language).toBe('en');
    expect(r.memory_dir).toBe(path.join(box.repo, '.pullmino'));
    expect(r.files_written).toHaveLength(7);
    expect(read(box.repo, '.pullmino/NEXT.md')).toContain('# my-project – Next steps');
    expect(read(box.repo, 'CLAUDE.md')).toContain('# Rules\n\n## Project memory (PullMino)');
    expect(getStatus(target()).memory?.mode).toBe('public');
    expect(() => runInit(target())).toThrow(/already has a PullMino memory/);
    expect(JSON.parse(read(box.home, 'projects.json'))).toHaveLength(1);
  });

  it('in Italian: Italian templates and CLAUDE.md section', () => {
    commit(box.repo, 'first', { 'src/a.js': 'a' });
    const r = runInit({ ...target(), name: 'mio', language: 'it', claudeMd: true, templates: true });
    expect(r.config.language).toBe('it');
    expect(read(box.repo, '.pullmino/NEXT.md')).toContain('# mio – Prossimi passi');
    expect(read(box.repo, '.pullmino/NEXT.md')).toContain('<!-- pm:id=punto hash=');
    expect(read(box.repo, 'CLAUDE.md')).toContain('## Memoria del progetto (PullMino)');
  });

  it('takes the default language from the global config', () => {
    commit(box.repo, 'first', { 'src/a.js': 'a' });
    write(box.home, 'config.yml', 'language: it\n');
    expect(runInit({ ...target(), name: 'mio' }).config.language).toBe('it');
  });

  it('recognizes a CLAUDE.md section already there in another language', () => {
    commit(box.repo, 'first', { 'CLAUDE.md': '# Regole\n\n## Memoria del progetto (PullMino)\n\nGià collegata.\n' });
    const r = runInit({ ...target(), name: 'mio', claudeMd: true });
    expect(r.claude_md).toBe('already there');
    expect(read(box.repo, 'CLAUDE.md')).not.toContain('Project memory');
  });

  it('private mode: nothing in the repo, memory in the vault found through the registry', () => {
    commit(box.repo, 'first', { 'src/a.js': 'a' });
    const r = runInit({ ...target(), mode: 'private', name: 'secret', claudeMd: true });
    expect(fs.existsSync(path.join(box.repo, '.pullmino'))).toBe(false);
    expect(r.memory_dir).toBe(path.join(box.home, 'vault', r.config.id));
    expect(read(box.repo, 'CLAUDE.md')).toContain('/pullmino-tour --short');
    expect(read(box.repo, 'CLAUDE.md')).not.toContain(box.home);
    const m = getStatus(target()).memory!;
    expect(m.mode).toBe('private');
    expect(getStatus({ project: 'secret' }).root).toBe(box.repo);
  });

  it('rejects a name already used by another project', () => {
    commit(box.repo, 'first', { 'src/a.js': 'a' });
    runInit({ ...target(), name: 'twin' });
    const other = makeRepo(box.dir, 'other');
    commit(other, 'first', { 'x.js': 'x' });
    expect(() => runInit({ cwd: other, name: 'twin' })).toThrow(/already used/);
    expect(fs.existsSync(path.join(other, '.pullmino'))).toBe(false);
  });
});

describe('apply', () => {
  it('writes the memory and makes a single [pullmino] commit with only the memory files', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const work = commit(box.repo, 'work', { 'src/b.js': 'b' });
    write(box.repo, 'src/in-progress.js', 'not committed');
    sh(box.repo, 'add', 'src/in-progress.js');
    const r = runApply({
      ...target(),
      today: TODAY,
      input: opsFile([
        { op: 'journal-add', title: 'Added b', content: '- Created `src/b.js`.', source: 'sessione' },
        { op: 'replace', file: 'NEXT.md', id: 'punto', content: 'Did b.' },
      ]),
      commit: 'wrap: added b',
    });
    expect(r.rejected).toHaveLength(0);
    expect(r.commit?.committed).toBe(true);
    expect(r.pending_commits).toBe(0);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] wrap: added b');
    expect(sh(box.repo, 'show', '--name-only', '--format=', 'HEAD').split('\n').sort()).toEqual(['.pullmino/JOURNAL.md', '.pullmino/NEXT.md']);
    // the user's work waiting to be committed stays where it was
    expect(sh(box.repo, 'status', '--porcelain')).toBe('A  src/in-progress.js');
    expect(parseMemory(read(box.repo, '.pullmino/JOURNAL.md')).sections[0]?.attrs.head).toBe(work);
  });

  it('without a git author writes the memory but refuses the commit with a clear message', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    sh(box.repo, 'config', 'user.name', '');
    const env = { ...process.env };
    process.env.GIT_CONFIG_GLOBAL = '/dev/null';
    process.env.GIT_CONFIG_SYSTEM = '/dev/null';
    try {
      expect(() =>
        runApply({ ...target(), input: opsFile([{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'x' }]), commit: 'wrap' }),
      ).toThrow(/git author not configured/);
    } finally {
      process.env = env;
    }
    expect(read(box.repo, '.pullmino/NEXT.md')).toContain('\nx\n');
  });

  it('--dry-run shows the diff and writes nothing; warns about files that are too long', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const before = read(box.repo, '.pullmino/NEXT.md');
    const long = Array.from({ length: 80 }, (_, i) => `- line ${i}`).join('\n');
    const r = runApply({ ...target(), dryRun: true, input: opsFile([{ op: 'replace', file: 'NEXT.md', id: 'da-fare', content: long }]) });
    expect(r.diff).toContain('+- line 79');
    expect(r.warnings.join(' ')).toContain('NEXT.md is longer than');
    expect(read(box.repo, '.pullmino/NEXT.md')).toBe(before);
  });

  it('in private mode commits nothing in the repo', () => {
    commit(box.repo, 'first', { 'src/a.js': 'a' });
    runInit({ ...target(), mode: 'private', name: 'priv' });
    const r = runApply({ ...target(), input: opsFile([{ op: 'create', file: 'NEXT.md', content: '# x\n\n## P\n<!-- pm:id=p -->\nhello\n' }]), commit: 'bootstrap' });
    expect(r.commit).toBeNull();
    expect(sh(box.repo, 'log', '--oneline').split('\n')).toHaveLength(1);
    expect(sh(box.repo, 'status', '--porcelain')).toBe('');
  });
});

describe('stamp --commit', () => {
  it('commits only the memory, with a [pullmino] commit that is not left to cover', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    write(box.repo, 'src/a.js', 'work in progress');
    expect(runStamp(target()).length).toBeGreaterThan(0);
    const first = commitStamp(target());
    expect(first?.committed).toBe(true);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] stamp: hashes added to the sections');
    expect(sh(box.repo, 'status', '--porcelain')).toBe('M src/a.js');
    const m = getStatus(target()).memory!;
    expect(m.pending_commits).toEqual([]);
    expect(m.unstamped_sections).toBe(0);
    expect(commitStamp(target())).toEqual({ committed: false, hash: null });
  });

  it('without new hashes the title does not mention stamp, and it can be given by hand', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    runStamp(target());
    commitStamp(target());
    const next = path.join(box.repo, '.pullmino', 'NEXT.md');
    fs.appendFileSync(next, '\none more line\n');
    expect(runStamp(target())).toEqual([]);
    expect(commitStamp(target())?.committed).toBe(true);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] memory updated');
    fs.appendFileSync(next, '\nanother line\n');
    expect(commitStamp(target(), 'field trials noted')?.committed).toBe(true);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] field trials noted');
  });

  it('a stamp done earlier and not committed keeps the stamp title', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    expect(runStamp(target()).length).toBeGreaterThan(0);
    expect(runStamp(target())).toEqual([]);
    expect(commitStamp(target())?.committed).toBe(true);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] stamp: hashes added to the sections');
  });
});

describe('check', () => {
  it('healthy memory: no errors', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    runStamp(target());
    sh(box.repo, 'commit', '-q', '-am', '[pullmino] stamp');
    const r = runCheck({ ...target(), today: '2026-11-15' });
    expect(r.ok).toBe(true);
    expect(r.findings).toEqual([]);
  });

  it('finds broken references, duplicate ids, secrets and missing files', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head, {
      'HOTSPOTS.md': '# Areas\n\n## A\n<!-- pm:id=a -->\nSee `src/gone.js`. token=abcdefgh12345678\n\n## B\n<!-- pm:id=a -->\nDuplicate.\n',
    });
    fs.rmSync(path.join(box.repo, '.pullmino/DECISIONS.md'));
    const r = runCheck({ ...target(), today: '2026-11-15' });
    expect(r.ok).toBe(false);
    expect(r.findings.filter((f) => f.level === 'error').map((f) => f.code).sort()).toEqual(['broken-ref', 'duplicate-id', 'missing-file', 'secret']);
  });

  it('reports stale sections and an old journal', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    for (let i = 0; i < 3; i++) commit(box.repo, `change ${i}`, { 'src/a.js': `a${i}` });
    const codes = runCheck({ ...target(), stale: 3, today: '2027-06-01' }).findings.map((f) => f.code);
    expect(codes).toContain('stale');
    expect(codes).toContain('old-journal');
    expect(codes).toContain('memory-behind');
  });
});

describe('tour', () => {
  it('builds the briefing from the memory and records the visit', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const first = buildTour(target());
    expect(first.parts.map((p) => p.key)).toEqual(['in-breve', 'come-e-fatto', 'dove-eri-rimasto', 'cosa-e-cambiato', 'attenzione', 'da-leggere']);
    expect(first.parts.map((p) => p.title)).toEqual(['In short', 'How it is built', 'Where you left off', 'What changed since the last visit', 'Watch out for', 'Read these first']);
    expect(first.parts[0]?.markdown).toContain('A demo project.');
    expect(first.parts[3]?.markdown).toContain('first tour');
    expect(first.parts[4]?.markdown).toContain('`src/a.js`');
    expect(first.parts[4]?.markdown).toContain('do not break it');
    expect(first.state).toEqual(['Memory up to date with the latest commit.']);
    commit(box.repo, 'news', { 'src/b.js': 'b' });
    const second = buildTour({ ...target(), noRecord: true });
    expect(second.parts[3]?.markdown).toContain('news');
    expect(second.state[0]).toContain('One commit is not in the memory yet');
  });

  it('an Italian memory gets an Italian briefing, labels included', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head, {}, 'it');
    const tour = buildTour(target());
    expect(tour.language).toBe('it');
    expect(tour.parts.map((p) => p.title)).toEqual(['In breve', 'Come è fatto', 'Dove eri rimasto', "Cosa è cambiato dall'ultima visita", 'Attenzione a', 'Da leggere per primi']);
    expect(tour.parts[0]?.markdown).toContain('Un progetto di prova.');
    expect(tour.parts[3]?.markdown).toContain('primo tour');
    expect(tour.parts[4]?.markdown).toContain('`src/a.js`');
    expect(tour.parts[4]?.markdown).toContain('non romperlo');
    expect(tour.state).toEqual(["Memoria aggiornata all'ultimo commit."]);
  });

  it('--short shows only "in short" and "where you left off"; does not change the memory', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const tour = buildTour({ ...target(), short: true });
    expect(tour.parts.map((p) => p.key)).toEqual(['in-breve', 'dove-eri-rimasto']);
    expect(sh(box.repo, 'status', '--porcelain')).toBe('');
  });
});

describe('context', () => {
  it('wrap: shows the useful diffs, sums up lockfiles, skips secret files and redacts secrets', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a\n' });
    seedMemory(box.repo, head);
    commit(box.repo, 'work', {
      'src/a.js': 'a\nconst API_KEY = "sk-ant-abcdefghijklmnopqrstuvwxyz";\n',
      'package-lock.json': '{"x":1}\n',
      '.env': 'DB_PASSWORD=supersecret123\n',
      'logo.png': '\u0000\u0001binary',
    });
    write(box.repo, 'src/new.js', 'untracked');
    const text = contextWrap(target());
    expect(text).toContain('## Commits to cover (1)');
    expect(text).toContain('### src/a.js');
    expect(text).toContain('[REDACTED]');
    expect(text).not.toContain('sk-ant-abcdef');
    expect(text).not.toContain('supersecret123');
    expect(text).toMatch(/`package-lock\.json`.*content left out/);
    expect(text).toMatch(/`\.env`.*may contain secrets/);
    expect(text).not.toContain('### package-lock.json');
    expect(text).toContain('`src/new.js` (new, untracked)');
  });

  it('wrap: truncates diffs that are too long', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a\n' });
    seedMemory(box.repo, head);
    commit(box.repo, 'lots', { 'src/big.js': Array.from({ length: 500 }, (_, i) => `line ${i}`).join('\n') });
    const text = contextWrap({ ...target(), maxLinesPerFile: 50 });
    expect(text).toMatch(/diff lines left out/);
    expect(text).not.toContain('line 400');
  });

  it('bootstrap: gathers structure, history, TODOs and transcripts', () => {
    commit(box.repo, 'first', { 'package.json': '{"name":"x"}', 'src/a.js': '// TODO: fix\n', 'README.md': '# x' });
    commit(box.repo, 'second', { 'src/a.js': '// TODO: fix\nx\n' });
    const dir = path.join(box.dir, 'claude-projects', box.repo.replace(/[^a-zA-Z0-9]/g, '-'));
    write(dir, 's1.jsonl', JSON.stringify({ type: 'user', origin: { kind: 'human' }, timestamp: '2026-01-01T00:00:00Z', message: { content: 'I want a login' } }) + '\n');
    const text = contextBootstrap(target());
    expect(text).toContain('`package.json`');
    expect(text).toContain('`README.md`');
    expect(text).toContain('`src/a.js` 2');
    expect(text).toMatch(/src\/a\.js:1:.*TODO/);
    expect(text).toMatch(/- \w+ \d{4}-\d{2}-\d{2} first\n- \w+ \d{4}-\d{2}-\d{2} second/);
    expect(text).toContain('s1.jsonl');
  });
});
