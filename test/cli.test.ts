import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { commit, seedMemory, useSandbox } from './helpers.js';

const cli = path.resolve('dist/cli.js');

describe('CLI compilata', () => {
  const box = useSandbox();
  beforeAll(() => {
    execFileSync('npx', ['tsup'], { stdio: 'ignore' });
  });
  const run = (args: string[], input?: string) =>
    spawnSync('node', [cli, ...args], { encoding: 'utf8', input, env: { ...process.env, PULLMINO_HOME: box.home, NO_COLOR: '1' } });

  it('status --json, apply da standard input e codici di uscita', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const status = JSON.parse(run(['-C', box.repo, '--json', 'status']).stdout);
    expect(status.memory.name).toBe('prova');

    const ok = run(['-C', box.repo, 'apply'], JSON.stringify([{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'Da stdin.' }]));
    expect(ok.status).toBe(0);
    expect(fs.readFileSync(path.join(box.repo, '.pullmino/NEXT.md'), 'utf8')).toContain('Da stdin.');

    const rejected = run(['-C', box.repo, 'apply'], JSON.stringify([{ op: 'replace', file: 'NEXT.md', id: 'boh', content: 'x' }]));
    expect(rejected.status).toBe(2);
    expect(rejected.stdout).toContain('Operazioni scartate: 1');

    const yaml = run(['-C', box.repo, 'apply'], '- op: replace\n  file: NEXT.md\n  id: punto\n  content: |\n    Prima riga.\n    Seconda con "virgolette" e `codice`.\n');
    expect(yaml.status).toBe(0);
    expect(fs.readFileSync(path.join(box.repo, '.pullmino/NEXT.md'), 'utf8')).toContain('Prima riga.\nSeconda con "virgolette" e `codice`.\n');

    const bad = run(['-C', box.repo, 'apply'], 'testo qualunque');
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('attesa una lista di operazioni');

    const visit = run(['-C', box.repo, 'tour', '--record-only']);
    expect(visit.stdout).toContain('Visita registrata');
    expect(JSON.parse(run(['-C', box.repo, '--json', 'status']).stdout).memory.last_tour).toBeTruthy();
  });

  it('fuori da un repo git dà un errore leggibile, senza stack trace', () => {
    const r = run(['-C', box.dir, 'status']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('non è dentro un repository git');
    expect(r.stderr).not.toContain('at ');
  });

  it('check esce con 1 se ci sono errori', () => {
    const head = commit(box.repo, 'primo', { 'src/a.js': 'a' });
    seedMemory(box.repo, head, { 'NEXT.md': '# x\n\n## P\n<!-- pm:id=p -->\nVedi `src/manca.js`.\n' });
    const r = run(['-C', box.repo, 'check']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('src/manca.js');
  });
});
