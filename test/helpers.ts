import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach } from 'vitest';

export interface Sandbox {
  /** Cartella radice temporanea. */
  dir: string;
  /** Repo git di prova. */
  repo: string;
  home: string;
}

export const sh = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export function write(root: string, file: string, content: string): void {
  const full = path.join(root, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

export const read = (root: string, file: string) => fs.readFileSync(path.join(root, file), 'utf8');

export function commit(repo: string, message: string, files: Record<string, string> = {}): string {
  for (const [file, content] of Object.entries(files)) write(repo, file, content);
  sh(repo, 'add', '-A');
  sh(repo, 'commit', '-q', '--allow-empty', '-m', message);
  return sh(repo, 'rev-parse', '--short', 'HEAD');
}

export function makeRepo(dir: string, name = 'repo'): string {
  const repo = path.join(dir, name);
  fs.mkdirSync(repo, { recursive: true });
  sh(repo, 'init', '-q', '-b', 'main');
  sh(repo, 'config', 'user.name', 'Prova');
  sh(repo, 'config', 'user.email', 'prova@example.com');
  sh(repo, 'config', 'commit.gpgsign', 'false');
  return fs.realpathSync(repo);
}

/** Un repo temporaneo e una cartella ~/.pullmino isolata per ogni test. */
export function useSandbox(): Sandbox {
  const box = {} as Sandbox;
  beforeEach(() => {
    box.dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pullmino-test-')));
    box.home = path.join(box.dir, 'home');
    process.env.PULLMINO_HOME = box.home;
    process.env.PULLMINO_CLAUDE_PROJECTS = path.join(box.dir, 'claude-projects');
    box.repo = makeRepo(box.dir);
  });
  afterEach(() => {
    fs.rmSync(box.dir, { recursive: true, force: true });
    delete process.env.PULLMINO_HOME;
    delete process.env.PULLMINO_CLAUDE_PROJECTS;
  });
  return box;
}

export const TODAY = '2026-11-14';

/** Memoria minima in modalità public, con l'ultima voce del diario che copre `head`. */
export function seedMemory(repo: string, head: string, extra: Record<string, string> = {}): void {
  const files: Record<string, string> = {
    'config.yml': 'id: 154159\nname: prova\nlanguage: it\ndeploy: vps\nmemory:\n  mode: public\n',
    'OVERVIEW.md': '# prova – Panoramica\n\n## In breve\n<!-- pm:id=in-breve -->\nUn progetto di prova.\n\n## Come si avvia\n<!-- pm:id=avvio -->\n`npm start`\n',
    'ARCHITECTURE.md': '# prova – Architettura\n\n## Mappa\n<!-- pm:id=mappa -->\nTutto sta in `src/a.js`.\n\n## Da leggere per primi\n<!-- pm:id=da-leggere -->\n- `src/a.js`: il cuore.\n',
    'DECISIONS.md': '# prova – Decisioni\n\n## D-001 · Prima scelta\n<!-- pm:id=d-001 source=utente date=2026-11-01 -->\n**Contesto:** x\n**Scelta:** y\n',
    'JOURNAL.md': `# prova – Diario\n\nDalla voce più recente alla più vecchia.\n\n## 2026-11-10 · Avvio\n<!-- pm:entry head=${head} source=sessione -->\n- Creato \`src/a.js\`.\n`,
    'NEXT.md': '# prova – Prossimi passi\n\n## Dove sono rimasto\n<!-- pm:id=punto -->\nAll\'inizio.\n\n## Da fare\n<!-- pm:id=da-fare -->\n- [ ] Tutto.\n',
    'HOTSPOTS.md': '# prova – Zone fragili\n\n## Il cuore\n<!-- pm:id=cuore -->\n**Dove:** `src/a.js`\n**Problema:** fragile.\n**Attenzione a:** non romperlo.\n',
    ...extra,
  };
  for (const [name, content] of Object.entries(files)) write(repo, `.pullmino/${name}`, content);
  sh(repo, 'add', '.pullmino');
  sh(repo, 'commit', '-q', '-m', '[pullmino] bootstrap della memoria', '--', '.pullmino');
}
