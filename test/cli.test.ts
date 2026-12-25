import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { commit, seedMemory, sh, useSandbox } from './helpers.js';

const cli = path.resolve('dist/cli.js');

describe('built CLI', () => {
  const box = useSandbox();
  beforeAll(() => {
    execFileSync('npx', ['tsup'], { stdio: 'ignore' });
  });
  const run = (args: string[], input?: string) =>
    spawnSync('node', [cli, ...args], { encoding: 'utf8', input, env: { ...process.env, PULLMINO_HOME: box.home, NO_COLOR: '1' } });

  it('init warns about a memory in a repo that is or may be public, unless the mode was chosen', () => {
    commit(box.repo, 'first', { 'src/a.js': 'a' });
    const bin = path.join(box.dir, 'bin');
    fs.mkdirSync(bin);
    const init = (visibility: string | null, ...args: string[]) => {
      fs.writeFileSync(path.join(bin, 'gh'), visibility ? `#!/bin/sh\necho ${visibility}\n` : '#!/bin/sh\nexit 1\n', { mode: 0o755 });
      fs.rmSync(path.join(box.repo, '.pullmino'), { recursive: true, force: true });
      const r = spawnSync('node', [cli, '-C', box.repo, 'init', '--yes', ...args], {
        encoding: 'utf8',
        env: { ...process.env, PULLMINO_HOME: box.home, NO_COLOR: '1', PATH: `${bin}${path.delimiter}${process.env.PATH}` },
      });
      expect(r.status).toBe(0);
      return r.stdout;
    };
    expect(init('PUBLIC')).not.toContain('! ');
    sh(box.repo, 'remote', 'add', 'origin', 'git@github.com:me/demo.git');
    expect(init('PUBLIC')).toContain('! this repo is public on GitHub');
    expect(init(null)).toContain('may be public');
    expect(init('PRIVATE')).not.toContain('! ');
    expect(init('PUBLIC', '--mode', 'public')).not.toContain('! ');
    // The way out suggested by the warning works.
    expect(init('PUBLIC', '--mode', 'private')).toContain('private mode');
    expect(fs.existsSync(path.join(box.repo, '.pullmino'))).toBe(false);
  });

  it('status --json, apply from standard input and exit codes', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head);
    const status = JSON.parse(run(['-C', box.repo, '--json', 'status']).stdout);
    expect(status.memory.name).toBe('demo');

    const ok = run(['-C', box.repo, 'apply'], JSON.stringify([{ op: 'replace', file: 'NEXT.md', id: 'punto', content: 'From stdin.' }]));
    expect(ok.status).toBe(0);
    expect(fs.readFileSync(path.join(box.repo, '.pullmino/NEXT.md'), 'utf8')).toContain('From stdin.');

    const rejected = run(['-C', box.repo, 'apply'], JSON.stringify([{ op: 'replace', file: 'NEXT.md', id: 'nope', content: 'x' }]));
    expect(rejected.status).toBe(2);
    expect(rejected.stdout).toContain('Operations rejected: 1');

    const yaml = run(['-C', box.repo, 'apply'], '- op: replace\n  file: NEXT.md\n  id: punto\n  content: |\n    First line.\n    Second with "quotes" and `code`.\n');
    expect(yaml.status).toBe(0);
    expect(fs.readFileSync(path.join(box.repo, '.pullmino/NEXT.md'), 'utf8')).toContain('First line.\nSecond with "quotes" and `code`.\n');

    const bad = run(['-C', box.repo, 'apply'], 'any text');
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('expected a list of operations');

    const visit = run(['-C', box.repo, 'tour', '--record-only']);
    expect(visit.stdout).toContain('Visit recorded');
    expect(JSON.parse(run(['-C', box.repo, '--json', 'status']).stdout).memory.last_tour).toBeTruthy();
  });

  it('outside a git repo gives a readable error, without a stack trace', () => {
    const r = run(['-C', box.dir, 'status']);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('is not inside a git repository');
    expect(r.stderr).not.toContain('at ');
  });

  it('check exits with 1 if there are errors', () => {
    const head = commit(box.repo, 'first', { 'src/a.js': 'a' });
    seedMemory(box.repo, head, { 'NEXT.md': '# x\n\n## P\n<!-- pm:id=p -->\nSee `src/missing.js`.\n' });
    const r = run(['-C', box.repo, 'check']);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('src/missing.js');
  });
});
