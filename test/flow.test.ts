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

/** Il percorso che seguono le skill: bootstrap, lavoro, wrap, secondo wrap, modifica a mano, tour. */
describe('flusso completo come lo eseguono le skill', () => {
  const box = useSandbox();
  const target = () => ({ cwd: box.repo });
  const apply = (yaml: string, extra: Record<string, unknown> = {}) => {
    const file = path.join(box.dir, 'ops.yml');
    fs.writeFileSync(file, yaml);
    return runApply({ ...target(), input: file, ...extra });
  };
  const templates = path.resolve('skills/_shared/templates');
  const indent = (text: string) => text.split('\n').map((l) => (l ? `    ${l}` : '')).join('\n');

  it('dal bootstrap al tour', () => {
    const phase1 = commit(box.repo, 'primo', { 'src/app.js': 'app\n', 'README.md': '# demo\n' });
    commit(box.repo, 'secondo', { 'src/db.js': 'db\n' });

    // --- bootstrap: init, commit del CLAUDE.md, sei create dai modelli
    const init = runInit({ ...target(), name: 'demo', description: 'Una demo', deploy: 'raspberry', mode: 'public', claudeMd: true });
    expect(init.claude_md).toBe('aggiunta');
    sh(box.repo, 'add', 'CLAUDE.md');
    sh(box.repo, 'commit', '-q', '-m', 'Collega la memoria PullMino in CLAUDE.md', '--', 'CLAUDE.md');
    const linked = sh(box.repo, 'rev-parse', '--short', 'HEAD');

    const fill = (name: string) =>
      fs.readFileSync(path.join(templates, name), 'utf8')
        .replaceAll('{{NOME}}', 'demo')
        .replace(/\{\{id-zona\}\}/g, 'cuore')
        .replace(/source=\{\{[^}]+\}\}/g, 'source=ricostruito')
        .replace(/date=\{\{[^}]+\}\}/g, 'date=2026-11-01')
        .replace(/\{\{AAAA-MM-GG\}\}/g, '2026-11-14')
        .replace(/\{\{`percorso\/file`\}\}/g, '`src/app.js`')
        .replace(/\{\{[^}]*\}\}/g, 'Testo di prova con `src/app.js`.');
    const older = `\n## 2026-10-01 · Prima fase\n<!-- pm:entry head=${phase1} source=ricostruito -->\n- Avvio.\n`;
    const ops = MEMORY_FILES.map((name) => `- op: create\n  file: ${name}\n  content: |\n${indent(fill(name) + (name === 'JOURNAL.md' ? older : ''))}`).join('\n');
    const boot = apply(ops, { commit: 'bootstrap della memoria', today: '2026-11-14' });
    expect(boot.rejected).toEqual([]);
    expect(boot.applied).toHaveLength(6);
    expect(boot.commit?.committed).toBe(true);
    expect(boot.pending_commits).toBe(0);

    const journal = parseMemory(read(box.repo, '.pullmino/JOURNAL.md')).sections;
    expect(journal.map((e) => e.attrs.head)).toEqual([linked, phase1]);
    expect(runCheck({ ...target(), today: '2026-11-14' }).findings).toEqual([]);
    expect(sh(box.repo, 'status', '--porcelain')).toBe('');
    expect(read(box.repo, '.pullmino/config.yml')).toContain('deploy: raspberry');

    // --- una sessione di lavoro, poi il wrap
    const work = commit(box.repo, 'login', { 'src/auth.js': 'auth\n' });
    expect(getStatus(target()).memory?.pending_commits).toHaveLength(1);
    const wrap = apply(
      `- op: journal-add
  title: Login
  source: sessione
  content: |
    - Aggiunto il login in \`src/auth.js\`, scelto al posto di OAuth perché c'è un solo utente.
- op: replace
  file: NEXT.md
  id: punto
  content: |
    Il login c'è. Manca il logout.
- op: add
  file: DECISIONS.md
  id: d-002
  title: D-002 · Login semplice
  source: sessione
  date: 2026-11-20
  content: |
    **Contesto:** serve un accesso.
    **Scelta:** password.
    **File:** \`src/auth.js\`
`,
      { commit: 'wrap: login', today: '2026-11-20' },
    );
    expect(wrap.rejected).toEqual([]);
    expect(wrap.pending_commits).toBe(0);
    expect(sh(box.repo, 'log', '-1', '--format=%s')).toBe('[pullmino] wrap: login');

    // --- secondo wrap nella stessa sessione: si aggiorna la voce, non se ne crea un'altra
    const more = commit(box.repo, 'logout', { 'src/auth.js': 'auth\nlogout\n' });
    const second = apply('- op: journal-update\n  title: Login e logout\n  append: |\n    - Aggiunto il logout.\n', { commit: 'wrap: login e logout', today: '2026-11-20' });
    expect(second.rejected).toEqual([]);
    const after = parseMemory(read(box.repo, '.pullmino/JOURNAL.md')).sections;
    expect(after).toHaveLength(3);
    expect(after[0]?.title).toBe('2026-11-20 · Login e logout');
    expect(after[0]?.attrs.head).toBe(more);
    expect(after[0]?.body.filter((l) => l.trim())).toHaveLength(2);
    expect(work).not.toBe(more);

    // --- l'utente corregge a mano una sezione: il wrap successivo non la sovrascrive
    write(box.repo, '.pullmino/NEXT.md', read(box.repo, '.pullmino/NEXT.md').replace('Manca il logout.', 'Nota mia: non toccare il login prima di gennaio.'));
    sh(box.repo, 'commit', '-q', '-am', 'appunto a mano');
    const blocked = apply('- op: replace\n  file: NEXT.md\n  id: punto\n  content: Sovrascritto.\n- op: replace\n  file: NEXT.md\n  id: da-fare\n  content: "- [ ] Avanti."\n', { today: '2026-11-21' });
    expect(blocked.rejected).toHaveLength(1);
    expect(blocked.rejected[0]?.reason).toContain('modificata a mano');
    expect(blocked.applied).toHaveLength(1);
    const next = read(box.repo, '.pullmino/NEXT.md');
    expect(next).toContain('Nota mia: non toccare il login prima di gennaio.');
    expect(next).toContain('- [ ] Avanti.');
    expect(getStatus(target()).memory?.protected_sections).toEqual([{ file: 'NEXT.md', id: 'punto', reason: 'edited' }]);

    // --- il tour legge tutto questo senza modificare nulla
    const before = sh(box.repo, 'status', '--porcelain');
    const tour = buildTour(target());
    expect(tour.parts.find((p) => p.key === 'dove-eri-rimasto')?.markdown).toContain('Nota mia');
    expect(tour.parts.find((p) => p.key === 'dove-eri-rimasto')?.markdown).toContain('Login e logout');
    expect(sh(box.repo, 'status', '--porcelain')).toBe(before);
  });
});
