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

describe('session hooks', () => {
  it('a session closed with commits and without a wrap is flagged, and a later wrap catches it up', () => {
    seedMemory(box.repo, commit(box.repo, 'first', { 'src/a.js': 'a' }));
    expect(runHook('session-start', hookInput('s1'))).toBe('');
    const made = commit(box.repo, 'work', { 'src/b.js': 'b' });
    runHook('session-end', hookInput('s1'));

    const m = getStatus(target()).memory!;
    expect(m.unwrapped_sessions).toHaveLength(1);
    expect(m.unwrapped_sessions[0]).toMatchObject({ session_id: 's1', to: made, commits: 1 });
    expect(buildTour({ ...target(), noRecord: true }).state.join(' ')).toContain('closed without a wrap');

    // The next session learns about it from the context added at start-up.
    const hello = runHook('session-start', hookInput('s2'));
    expect(hello).toContain('A previous session was closed without /pullmino-wrap');
    expect(hello).toContain('1 commit yet');

    apply('- op: journal-add\n  title: Catch-up\n  source: ricostruito\n  content: "- Added `src/b.js`."\n', { today: '2026-11-20' });
    expect(getStatus(target()).memory!.unwrapped_sessions).toEqual([]);
    const state = JSON.parse(read(box.home, 'local/154159.json')) as { unwrapped: unknown[]; sessions: Record<string, unknown> };
    expect(state.unwrapped).toEqual([]);
    expect(Object.keys(state.sessions).sort()).toEqual(['s1', 's2']);
  });

  it('does not flag sessions without commits or those closed after the wrap', () => {
    seedMemory(box.repo, commit(box.repo, 'first', { 'src/a.js': 'a' }));
    runHook('session-start', hookInput('s1'));
    runHook('session-end', hookInput('s1'));
    runHook('session-start', hookInput('s2'));
    commit(box.repo, 'work', { 'src/b.js': 'b' });
    apply('- op: journal-add\n  title: Work\n  source: sessione\n  content: "- Added `src/b.js`."\n', { commit: 'wrap', today: '2026-11-20' });
    runHook('session-end', hookInput('s2'));
    expect(getStatus(target()).memory!.unwrapped_sessions).toEqual([]);
  });

  it('resuming a session does not move its start', () => {
    const first = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, first);
    runHook('session-start', hookInput('s1'));
    commit(box.repo, 'work', { 'src/b.js': 'b' });
    runHook('session-start', hookInput('s1'));
    expect(getStatus({ ...target(), session: 's1' }).memory!.current_session?.head).toBe(sh(box.repo, 'rev-parse', '--short', 'HEAD~1'));
  });

  it('a session closed and then resumed keeps its start and its commits', () => {
    seedMemory(box.repo, commit(box.repo, 'first', { 'src/a.js': 'a' }));
    const first = sh(box.repo, 'rev-parse', '--short', 'HEAD');
    runHook('session-start', hookInput('s1'));
    const made = commit(box.repo, 'work', { 'src/b.js': 'b' });
    runHook('session-end', hookInput('s1'));
    expect(getStatus(target()).memory!.unwrapped_sessions).toHaveLength(1);

    // Resumed: the start stays the first one and the session is no longer flagged as closed without a wrap.
    const hello = runHook('session-start', hookInput('s1'));
    expect(hello).not.toContain('closed without /pullmino-wrap');
    expect(hello).toContain('does not record 1 commit yet');
    const m = getStatus({ ...target(), session: 's1' }).memory!;
    expect(m.current_session?.head).toBe(first);
    expect(m.current_session?.ended_at).toBeUndefined();
    expect(m.unwrapped_sessions).toEqual([]);
    const text = contextWrap({ ...target(), session: 's1' });
    expect(text).toContain('### From this session (1)');
    expect(text).toContain('### Made outside this session (0)');
    expect(text).toContain(made);

    // Closed again without a wrap: flagged once, with the start of the first opening.
    runHook('session-end', hookInput('s1'));
    expect(getStatus(target()).memory!.unwrapped_sessions).toMatchObject([{ session_id: 's1', from: first, commits: 1 }]);
  });

  it('forgets sessions idle for more than 30 days', () => {
    seedMemory(box.repo, commit(box.repo, 'first', { 'src/a.js': 'a' }));
    runHook('session-start', hookInput('old'), new Date('2026-01-01T10:00:00Z'));
    runHook('session-end', hookInput('old'), new Date('2026-01-01T12:00:00Z'));
    runHook('session-start', hookInput('new'), new Date('2026-03-01T10:00:00Z'));
    const state = JSON.parse(read(box.home, 'local/154159.json')) as { sessions: Record<string, unknown> };
    expect(Object.keys(state.sessions)).toEqual(['new']);
  });

  it('exits silently outside a repo, without a memory or with malformed input', () => {
    expect(runHook('session-start', 'not json')).toBe('');
    expect(runHook('session-end', JSON.stringify({ session_id: 's', cwd: box.dir }))).toBe('');
    commit(box.repo, 'first', { 'src/a.js': 'a' });
    expect(runHook('session-start', hookInput('s1'))).toBe('');
    expect(fs.existsSync(path.join(box.home, 'local'))).toBe(false);
  });

  it('install-hooks adds the hooks only once and leaves the rest alone', () => {
    const file = path.join(box.dir, 'claude', 'settings.json');
    write(box.dir, 'claude/settings.json', JSON.stringify({ model: 'x', hooks: { SessionEnd: [{ hooks: [{ type: 'command', command: 'other' }] }] } }));
    expect(installHooks(file)).toMatchObject({ changed: true, events: ['SessionStart', 'SessionEnd'] });
    expect(installHooks(file).changed).toBe(false);
    const settings = JSON.parse(fs.readFileSync(file, 'utf8')) as { model: string; hooks: Record<string, { hooks: { command: string }[] }[]> };
    expect(settings.model).toBe('x');
    expect(settings.hooks.SessionEnd?.map((g) => g.hooks[0]?.command)).toEqual(['other', 'pullmino hook session-end']);
    expect(settings.hooks.SessionStart?.[0]?.hooks[0]?.command).toBe('pullmino hook session-start');

    expect(installHooks(file, { remove: true }).changed).toBe(true);
    const after = JSON.parse(fs.readFileSync(file, 'utf8')) as { hooks: Record<string, unknown[]> };
    expect(after.hooks).toEqual({ SessionEnd: [{ hooks: [{ type: 'command', command: 'other' }] }] });
    expect(installHooks(path.join(box.dir, 'new', 'settings.json')).changed).toBe(true);
  });
});

describe('wrap context', () => {
  it('separates the session commits from those made outside it', () => {
    seedMemory(box.repo, commit(box.repo, 'first', { 'src/a.js': 'a' }));
    write(box.repo, 'src/outside.js', 'outside');
    sh(box.repo, 'add', '-A');
    sh(box.repo, 'commit', '-q', '-m', 'made elsewhere', '-m', 'Explanation in the message body.');
    runHook('session-start', hookInput('s1'));
    commit(box.repo, 'made here', { 'src/inside.js': 'inside' });

    const text = contextWrap({ ...target(), session: 's1' });
    expect(text).toContain('## Commits to cover (2)');
    const [own = '', outside = ''] = text.split('### Made outside this session (1)');
    expect(own).toContain('### From this session (1)');
    expect(own).toContain('made here');
    expect(own).not.toContain('made elsewhere');
    expect(outside).toContain('made elsewhere');
    expect(outside).toContain('> Explanation in the message body.');
    expect(outside).toContain('provenance `ricostruito`');
    const diffs = text.split('## Changes in the commits of this session');
    expect(diffs[0]).toContain('### src/outside.js');
    expect(diffs[0]).not.toContain('### src/inside.js');
    expect(diffs[1]).toContain('### src/inside.js');

    // Without the start of the session there is no splitting: it says so.
    const unknown = contextWrap({ ...target(), session: 'never-seen' });
    expect(unknown).toContain('The start of this session is not known');
    expect(unknown).toContain('made elsewhere');
    expect(unknown).toContain('> Explanation in the message body.');
  });

  it('flags the changes that usually hide a decision', () => {
    const base = commit(box.repo, 'first', {
      'package.json': JSON.stringify({ dependencies: { express: '1', lodash: '1' } }),
      'requirements.txt': 'flask==3.0\n# comment\nrequests>=2\n',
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
    write(box.repo, 'src/dashboard/index.js', 'not committed yet');

    const status = getStatus(target()).memory!;
    const hints = decisionHints(box.repo, base, status.pending_commits).join('\n');
    expect(hints).toContain('Dependencies added in `package.json`: hono, vitest.');
    expect(hints).toContain('Dependencies removed from `package.json`: express.');
    expect(hints).toContain('Dependencies added in `requirements.txt`: httpx.');
    expect(hints).toContain('Dependencies removed from `requirements.txt`: requests.');
    expect(hints).toContain('Data schema: new files `db/migrations/001_init.sql`.');
    expect(hints).toContain('`deploy/app.service`');
    expect(hints).toContain('Removed folders: legacy/.');
    expect(hints).not.toContain('legacy/sub');
    expect(hints).toMatch(/New folders: .*`src\/dashboard\/`/);
    expect(hints).toMatch(/New folders: .*`db\/`/);
    expect(hints).toContain('talks about a replacement or something given up: "Sostituito express con hono"');

    const text = contextWrap(target());
    expect(text).toContain('## Possible decisions to record');
    expect(text).toContain('Next free id: `d-002`');
  });

  it('without relevant changes it makes up no clues', () => {
    const base = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, base);
    commit(box.repo, 'touch-up', { 'src/a.js': 'aa' });
    expect(decisionHints(box.repo, base, getStatus(target()).memory!.pending_commits)).toEqual([]);
    expect(nextDecisionId(undefined)).toBe('d-001');
  });
});

describe('journal compaction', () => {
  const ctx = (today: string, language?: string) => ({ memoryDir: path.join(box.dir, 'mem'), head: 'abc1234', today, ...(language ? { language } : {}) });
  const journal = () => parseMemory(read(path.join(box.dir, 'mem'), 'JOURNAL.md')).sections;
  const seed = () =>
    applyOps(ctx('2026-11-14'), [
      {
        op: 'create',
        file: 'JOURNAL.md',
        content:
          '# Journal\n\n## 2026-11-10 · Recent\n<!-- pm:entry head=h5 source=sessione -->\n- five\n\n## 2026-08-20 · End of August\n<!-- pm:entry head=h4 source=sessione -->\n- four\n\n## 2026-08-03 · Start of August\n<!-- pm:entry head=h3 source=ricostruito -->\n- three\n\n## 2026-07-15 · July\n<!-- pm:entry head=h2 source=utente -->\n- two\n',
      },
    ]);

  it('sums up a month in one entry, with the least reliable provenance and the latest HEAD', () => {
    seed();
    const r = applyOps(ctx('2026-11-14'), [{ op: 'journal-compact', month: '2026-08', content: '- August: three and four.' }]);
    expect(r.rejected).toEqual([]);
    const entries = journal();
    expect(entries.map((e) => e.title)).toEqual(['2026-11-10 · Recent', '2026-08-20 · Summary of August 2026', '2026-07-15 · July']);
    expect(entries[1]?.attrs).toMatchObject({ head: 'h4', source: 'ricostruito', compacted: '2' });
    expect(entries[1]?.attrs.hash).toMatch(/^[0-9a-f]{8}$/);
  });

  it('in an Italian memory the summary title is in Italian', () => {
    seed();
    applyOps(ctx('2026-11-14', 'it'), [{ op: 'journal-compact', month: '2026-08', content: '- Agosto.' }]);
    expect(journal()[1]?.title).toBe('2026-08-20 · Riassunto di agosto 2026');
  });

  it('rejects recent months, those with a single entry and entries edited by hand', () => {
    seed();
    const one = applyOps(ctx('2026-11-14'), [{ op: 'journal-compact', month: '2026-07', content: '- x' }]);
    expect(one.rejected[0]?.reason).toContain('nothing to compact');
    const recent = applyOps(ctx('2026-09-15'), [{ op: 'journal-compact', month: '2026-08', content: '- x' }]);
    expect(recent.rejected[0]?.reason).toContain('newer than 60 days');

    const file = path.join(box.dir, 'mem', 'JOURNAL.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('- three', '- three, fixed by hand'));
    const edited = applyOps(ctx('2026-11-14'), [{ op: 'journal-compact', month: '2026-08', content: '- x' }]);
    expect(edited.rejected[0]?.reason).toContain('edited by hand');
    expect(journal()).toHaveLength(4);
    expect(applyOps(ctx('2026-11-14'), [{ op: 'journal-compact', month: '2026-08', content: '- x' }], { force: ['journal'] }).rejected).toEqual([]);
  });

  it('tells which months can be compacted', () => {
    seed();
    const loaded = loadMemoryFiles(path.join(box.dir, 'mem')).get('JOURNAL.md');
    expect(compactableMonths(loaded, '2026-11-14')).toEqual([{ month: '2026-08', entries: ['2026-08-20 · End of August', '2026-08-03 · Start of August'] }]);
    expect(compactableMonths(loaded, '2026-09-15')).toEqual([]);
  });
});

describe('non-interactive wrap', () => {
  it('does not start if there is nothing to cover', () => {
    seedMemory(box.repo, commit(box.repo, 'first', { 'src/a.js': 'a' }));
    const r = runAutoWrap({ ...target(), run: () => { throw new Error('should not have started'); } });
    expect(r.skipped).toContain('no commits to cover');
  });

  it('runs claude with only the permissions it needs and cleans up the temporary folder', () => {
    seedMemory(box.repo, commit(box.repo, 'first', { 'src/a.js': 'a' }));
    commit(box.repo, 'work', { 'src/b.js': 'b' });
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
        return { status: 0, output: 'done' };
      },
    });
    const call = seen as unknown as { args: string[]; cwd: string; dirExisted: boolean };
    expect(call.cwd).toBe(box.repo);
    expect(call.dirExisted).toBe(true);
    expect(call.args).toContain('Bash(pullmino:*)');
    expect(call.args).not.toContain('--dangerously-skip-permissions');
    expect(fs.existsSync(r.ops_dir ?? '')).toBe(false);
    expect(r).toMatchObject({ exit_code: 0, output: 'done', pending_before: 1, pending_after: 1 });
  });
});
