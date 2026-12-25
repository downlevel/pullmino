import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readGlobalConfig, serializeProjectConfig, type Mode, type ProjectConfig } from '../core/config.js';
import { PullminoError } from '../core/errors.js';
import { packageRoot, vaultDir, writeFileAtomic } from '../core/paths.js';
import { locateMemory, MEMORY_FILES, resolveRoot, type Target } from '../core/project.js';
import { registerProject } from '../core/registry.js';
import { git } from '../git/git.js';
import { CLAUDE_MD_HEADINGS, memoryLanguage, memoryText } from '../memory/lang.js';
import { stampMissing } from '../memory/ops.js';

export interface InitOptions extends Target {
  name?: string;
  description?: string;
  language?: string;
  deploy?: string;
  mode?: Mode;
  /** Also writes the six files from the templates, to be filled in by hand. */
  templates?: boolean;
  /** Adds the PullMino section to CLAUDE.md (the option counts as confirmation). */
  claudeMd?: boolean;
}

export interface InitResult {
  root: string;
  memory_dir: string;
  config: ProjectConfig;
  files_written: string[];
  claude_md: 'added' | 'already there' | 'not requested';
}

/** Suggested values, worked out from the repo. */
export function detectDefaults(root: string): { name: string; description?: string; deploy: string } {
  let name = path.basename(root);
  let description: string | undefined;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { name?: string; description?: string };
    if (pkg.name) name = pkg.name.replace(/^@[^/]+\//, '');
    if (pkg.description) description = pkg.description;
  } catch {
    /* no package.json */
  }
  let deploy = 'other';
  if (fs.existsSync(path.join(root, 'vercel.json')) || fs.existsSync(path.join(root, '.vercel'))) deploy = 'vercel';
  else if ((git(['ls-files'], root) ?? '').split('\n').some((f) => /\.service$|nginx|Caddyfile|^docker-compose\.ya?ml$/i.test(f))) deploy = 'vps';
  return { name, ...(description ? { description } : {}), deploy };
}

/** Visibility of the GitHub repo behind `origin`, asked to `gh`. `none` without a remote, `unknown` if it cannot tell. */
export function repoVisibility(root: string): 'public' | 'private' | 'unknown' | 'none' {
  const remote = git(['remote', 'get-url', 'origin'], root);
  if (!remote) return 'none';
  const repo = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?\/?$/i.exec(remote)?.[1];
  if (!repo) return 'unknown';
  try {
    const out = execFileSync('gh', ['repo', 'view', repo, '--json', 'visibility', '--jq', '.visibility'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim();
    if (out === 'PUBLIC') return 'public';
    return out === 'PRIVATE' || out === 'INTERNAL' ? 'private' : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** Warning for a memory that ended up in the repo because nobody chose the mode. */
export function publicModeWarning(root: string): string | null {
  const visibility = repoVisibility(root);
  if (visibility === 'none' || visibility === 'private') return null;
  const why = visibility === 'public' ? 'this repo is public on GitHub' : 'this repo has a remote and may be public';
  return `${why}: once pushed, the memory in .pullmino/ is readable by anyone who can see the repo. To keep it outside, delete .pullmino/ and run \`pullmino init --mode private\`.`;
}

/** The CLAUDE.md section, in the memory's language. */
export function claudeMdSection(mode: Mode, language?: string): string {
  const t = memoryText(language).claudeMd;
  return `${t.heading}\n\n${mode === 'public' ? t.readPublic : t.readPrivate}\n${t.rules}\n`;
}

export function addClaudeMdSection(root: string, mode: Mode, language?: string): 'added' | 'already there' {
  const file = path.join(root, 'CLAUDE.md');
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (CLAUDE_MD_HEADINGS.some((h) => current.includes(h))) return 'already there';
  const sep = current === '' ? '' : current.endsWith('\n\n') ? '' : current.endsWith('\n') ? '\n' : '\n\n';
  writeFileAtomic(file, current + sep + claudeMdSection(mode, language));
  return 'added';
}

export function runInit(options: InitOptions = {}): InitResult {
  const root = resolveRoot(options);
  if (locateMemory(root)) throw new PullminoError('this repo already has a PullMino memory. Use `pullmino status`.');
  const defaults = detectDefaults(root);
  const mode = options.mode ?? 'public';
  const config: ProjectConfig = {
    id: crypto.randomBytes(3).toString('hex'),
    name: options.name ?? defaults.name,
    ...(options.description ?? defaults.description ? { description: options.description ?? defaults.description } : {}),
    language: options.language ?? readGlobalConfig().language,
    deploy: options.deploy ?? defaults.deploy,
    memory: { mode },
    ignore: [],
  };
  // The registry rejects duplicate names: this must happen before writing any file.
  registerProject({ id: config.id, name: config.name, path: root, mode, remote: git(['remote', 'get-url', 'origin'], root) });

  const dir = mode === 'public' ? path.join(root, '.pullmino') : vaultDir(config.id);
  const written: string[] = [];
  writeFileAtomic(path.join(dir, 'config.yml'), serializeProjectConfig(config));
  written.push('config.yml');

  if (options.templates) {
    const templates = path.join(packageRoot(), 'skills', '_shared', 'templates', memoryLanguage(config.language));
    for (const name of MEMORY_FILES) {
      const text = fs.readFileSync(path.join(templates, name), 'utf8').replaceAll('{{NAME}}', config.name);
      writeFileAtomic(path.join(dir, name), stampMissing(text).text);
      written.push(name);
    }
  }

  const claude = options.claudeMd ? addClaudeMdSection(root, mode, config.language) : 'not requested';
  return { root, memory_dir: dir, config, files_written: written, claude_md: claude };
}
