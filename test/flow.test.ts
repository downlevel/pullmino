import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runApply } from '../src/commands/apply.js';
import { runCheck } from '../src/commands/check.js';
import { runInit } from '../src/commands/init.js';
import { getStatus } from '../src/commands/status.js';
import { buildTour } from '../src/commands/tour.js';
import { MEMORY_FILES } from '../src/core/project.js';
import { parseMemory } from '../src/memory/sections.js';
import { commit, read, sh, useSandbox, write } from './helpers.js';

/** The path the skills follow: bootstrap, work, wrap, second wrap, hand edit, tour. In both template languages. */
describe('complete flow as the skills run it', () => {
  const box = useSandbox();
  const target = () => ({ cwd: box.repo });
  const apply = (yaml: string, extra: Record<string, unknown> = {}) => {
    const file = path.join(box.dir, 'ops.yml');
    fs.writeFileSync(file, yaml);
    return runApply({ ...target(), input: file, ...extra });
  };
  const indent = (text: string) => text.split('\n').map((l) => (l ? `    ${l}` : '')).join('\n');

  it.each(['en', 'it'] as const)('from bootstrap to tour (%s templates)', (language) => {
    const templates = path.resolve('skills/_shared/templates', language);
    const phase1 = commit(box.repo, 'first', { 'src/app.js': 'app\n', 'README.md': '# demo\n' });
    commit(box.repo, 'second', { 'src/db.js': 'db\n' });

    // --- bootstrap: init, CLAUDE.md commit, six creates from the templates
    const init = runInit({ ...target(), name: 'demo', description: 'A demo', deploy: 'raspberry', mode: 'public', language, claudeMd: true });
    expect(init.claude_md).toBe('added');
    sh(box.repo, 'add', 'CLAUDE.md');
    sh(box.repo, 'commit', '-q', '-m', 'Connect the PullMino memory in CLAUDE.md', '--', 'CLAUDE.md');
    const linked = sh(box.repo, 'rev-parse', '--short', 'HEAD');

    const fill = (name: string) =>
      fs.readFileSync(path.join(templates, name), 'utf8')
        .replaceAll('{{NAME}}', 'demo')
        .replace(/pm:id=\{\{[^}]+\}\}/g, 'pm:id=core')
        .replace(/source=\{\{[^}]+\}\}/g, 'source=ricostruito')
        .replace(/date=\{\{[^}]+\}\}/g, 'date=2026-11-01')
        .replace(/^## \{\{[^}]+\}\} ·/gm, '## 2026-11-14 ·')
        .replace(/\{\{`[^`]+`\}\}/g, '`src/app.js`')
        .replace(/\{\{[^}]*\}\}/g, 'Sample text with `src/app.js`.');
    const older = `\n## 2026-10-01 · First phase\n<!-- pm:entry head=${phase1} source=ricostruito -->\n- Kick-off.\n`;
    const ops = MEMORY_FILES.map((name) => `- op: create\n  file: ${name}\n  content: |\n${indent(fill(name) + (name === 'JOURNAL.md' ? older : ''))}`).join('\n');
    const boot = apply(ops, { commit: 'memory bootstrap', today: '2026-11-14' });
    expect(boot.rejected).toEqual([]);
    expect(boot.applied).toHaveLength(6);
    expect(boot.commit?.committed).toBe(true);
    expect(boot.pending_commits).toBe(0);

    const journal = parseMemory(read(box.repo, '.pullmino/JOURNAL.md')).sections;
    expect(journal.map((e) => e.attrs.head)).toEqual([linked, phase1]);
    expect(runCheck({ ...target(), today: '2026-11-14' }).findings).toEqual([]);
    expect(sh(box.repo, 'status', '--porcelain')).toBe('');
    expect(read(box.repo, '.pullmino/config.yml')).toContain('deploy: raspberry');

    // --- a work session, then the wrap
    const work = commit(box.repo, 'login', { 'src/auth.js': 'auth\n' });
    expect(getStatus(target()).memory?.pending_commits).toHaveLength(1);
    const wrap = apply(
      `- op: journal-add
  title: Login
  source: sessione
  content: |
    - Added login in \`src/auth.js\`, chosen over OAuth because there is a single user.
- op: replace
  file: NEXT.md
  id: punto
  content: |
    Login is there. Logout is missing.
- op: add
  file: DECISIONS.md
  id: d-002
  title: D-002 · Simple login
  source: sessione
  date: 2026-11-20
  content: |
    **Context:** access is needed.
    **Choice:** password.
    **Files:** \`src/auth.js\`
`,
      { commit: 'wrap: login', today: '2026-11-20' },
    );
    expect(wrap.rejected).toEqual([]);
    expect(wrap.pending_commits).toBe(0);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] wrap: login');

    // --- second wrap in the same session: the entry is updated, no new one is created
    const more = commit(box.repo, 'logout', { 'src/auth.js': 'auth\nlogout\n' });
    const second = apply('- op: journal-update\n  title: Login and logout\n  append: |\n    - Added logout.\n', { commit: 'wrap: login and logout', today: '2026-11-20' });
    expect(second.rejected).toEqual([]);
    const after = parseMemory(read(box.repo, '.pullmino/JOURNAL.md')).sections;
    expect(after).toHaveLength(3);
    expect(after[0]?.title).toBe('2026-11-20 · Login and logout');
    expect(after[0]?.attrs.head).toBe(more);
    expect(after[0]?.body.filter((l) => l.trim())).toHaveLength(2);
    expect(work).not.toBe(more);

    // --- the user fixes a section by hand: the next wrap does not overwrite it
    write(box.repo, '.pullmino/NEXT.md', read(box.repo, '.pullmino/NEXT.md').replace('Logout is missing.', 'My note: do not touch login before January.'));
    sh(box.repo, 'commit', '-q', '-am', 'note by hand');
    const blocked = apply('- op: replace\n  file: NEXT.md\n  id: punto\n  content: Overwritten.\n- op: replace\n  file: NEXT.md\n  id: da-fare\n  content: "- [ ] Onward."\n', { today: '2026-11-21' });
    expect(blocked.rejected).toHaveLength(1);
    expect(blocked.rejected[0]?.reason).toContain('edited by hand');
    expect(blocked.applied).toHaveLength(1);
    const next = read(box.repo, '.pullmino/NEXT.md');
    expect(next).toContain('My note: do not touch login before January.');
    expect(next).toContain('- [ ] Onward.');
    expect(getStatus(target()).memory?.protected_sections).toEqual([{ file: 'NEXT.md', id: 'punto', reason: 'edited' }]);

    // --- the tour reads all of this without changing anything
    const before = sh(box.repo, 'status', '--porcelain');
    const tour = buildTour(target());
    expect(tour.parts.find((p) => p.key === 'dove-eri-rimasto')?.markdown).toContain('My note');
    expect(tour.parts.find((p) => p.key === 'dove-eri-rimasto')?.markdown).toContain('Login and logout');
    expect(tour.parts.find((p) => p.key === 'attenzione')?.markdown).toContain('`src/app.js`');
    expect(sh(box.repo, 'status', '--porcelain')).toBe(before);
  });
});
