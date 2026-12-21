import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { serializeProjectConfig, type Mode, type ProjectConfig } from '../core/config.js';
import { PullminoError } from '../core/errors.js';
import { packageRoot, vaultDir, writeFileAtomic } from '../core/paths.js';
import { locateMemory, MEMORY_FILES, resolveRoot, type Target } from '../core/project.js';
import { registerProject } from '../core/registry.js';
import { git } from '../git/git.js';
import { stampMissing } from '../memory/ops.js';

export interface InitOptions extends Target {
  name?: string;
  description?: string;
  language?: string;
  deploy?: string;
  mode?: Mode;
  /** Scrive anche i sei file dai modelli, da compilare a mano. */
  templates?: boolean;
  /** Aggiunge la sezione PullMino al CLAUDE.md (l'opzione vale come conferma). */
  claudeMd?: boolean;
}

export interface InitResult {
  root: string;
  memory_dir: string;
  config: ProjectConfig;
  files_written: string[];
  claude_md: 'aggiunta' | 'già presente' | 'non richiesta';
}

/** Valori proposti, ricavati dal repo. */
export function detectDefaults(root: string): { name: string; description?: string; deploy: string } {
  let name = path.basename(root);
  let description: string | undefined;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { name?: string; description?: string };
    if (pkg.name) name = pkg.name.replace(/^@[^/]+\//, '');
    if (pkg.description) description = pkg.description;
  } catch {
    /* nessun package.json */
  }
  let deploy = 'other';
  if (fs.existsSync(path.join(root, 'vercel.json')) || fs.existsSync(path.join(root, '.vercel'))) deploy = 'vercel';
  else if ((git(['ls-files'], root) ?? '').split('\n').some((f) => /\.service$|nginx|Caddyfile|^docker-compose\.ya?ml$/i.test(f))) deploy = 'vps';
  return { name, ...(description ? { description } : {}), deploy };
}

export const CLAUDE_MD_HEADING = '## Memoria del progetto (PullMino)';

export function claudeMdSection(mode: Mode): string {
  const first =
    mode === 'public'
      ? 'Prima di lavorare leggi la memoria del progetto: `.pullmino/OVERVIEW.md`, `.pullmino/ARCHITECTURE.md` e `.pullmino/NEXT.md`.'
      : 'Prima di lavorare esegui `/pullmino-tour --short`.';
  return `${CLAUDE_MD_HEADING}\n\n${first}\nNon modificare i file di memoria durante il lavoro. A fine sessione, se hai fatto modifiche al progetto, esegui \`/pullmino-wrap\`.\n`;
}

export function addClaudeMdSection(root: string, mode: Mode): 'aggiunta' | 'già presente' {
  const file = path.join(root, 'CLAUDE.md');
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (current.includes(CLAUDE_MD_HEADING)) return 'già presente';
  const sep = current === '' ? '' : current.endsWith('\n\n') ? '' : current.endsWith('\n') ? '\n' : '\n\n';
  writeFileAtomic(file, current + sep + claudeMdSection(mode));
  return 'aggiunta';
}

export function runInit(options: InitOptions = {}): InitResult {
  const root = resolveRoot(options);
  if (locateMemory(root)) throw new PullminoError(`questo repo ha già una memoria PullMino. Usa \`pullmino status\`.`);
  const defaults = detectDefaults(root);
  const mode = options.mode ?? 'public';
  const config: ProjectConfig = {
    id: crypto.randomBytes(3).toString('hex'),
    name: options.name ?? defaults.name,
    ...(options.description ?? defaults.description ? { description: options.description ?? defaults.description } : {}),
    language: options.language ?? 'it',
    deploy: options.deploy ?? defaults.deploy,
    memory: { mode },
    ignore: [],
  };
  // Il registro rifiuta i nomi duplicati: va fatto prima di scrivere qualunque file.
  registerProject({ id: config.id, name: config.name, path: root, mode, remote: git(['remote', 'get-url', 'origin'], root) });

  const dir = mode === 'public' ? path.join(root, '.pullmino') : vaultDir(config.id);
  const written: string[] = [];
  writeFileAtomic(path.join(dir, 'config.yml'), serializeProjectConfig(config));
  written.push('config.yml');

  if (options.templates) {
    const templates = path.join(packageRoot(), 'skills', '_shared', 'templates');
    for (const name of MEMORY_FILES) {
      const text = fs.readFileSync(path.join(templates, name), 'utf8').replaceAll('{{NOME}}', config.name);
      writeFileAtomic(path.join(dir, name), stampMissing(text).text);
      written.push(name);
    }
  }

  const claude = options.claudeMd ? addClaudeMdSection(root, mode) : 'non richiesta';
  return { root, memory_dir: dir, config, files_written: written, claude_md: claude };
}
