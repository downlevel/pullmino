import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

/** Cartella dei dati di PullMino fuori dai repo. PULLMINO_HOME la sposta (usato nei test). */
export function pullminoHome(): string {
  return process.env.PULLMINO_HOME ?? path.join(os.homedir(), '.pullmino');
}

export const registryPath = () => path.join(pullminoHome(), 'projects.json');
export const globalConfigPath = () => path.join(pullminoHome(), 'config.yml');
export const vaultDir = (id: string) => path.join(pullminoHome(), 'vault', id);
export const localStatePath = (id: string) => path.join(pullminoHome(), 'local', `${id}.json`);

/** Radice del pacchetto installato (dove stanno `skills/`), partendo da dist/ o da src/. */
export function packageRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 5; i++) {
    if (fs.existsSync(path.join(dir, 'package.json')) && fs.existsSync(path.join(dir, 'skills'))) return dir;
    dir = path.dirname(dir);
  }
  throw new Error('cartella del pacchetto PullMino non trovata');
}

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** Scrittura atomica: file temporaneo nella stessa cartella, poi rename. */
export function writeFileAtomic(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, file);
}

export function writeJson(file: string, data: unknown): void {
  writeFileAtomic(file, JSON.stringify(data, null, 2) + '\n');
}
