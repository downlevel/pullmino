import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { PullminoError } from '../core/errors.js';

/** Esegue git e restituisce l'output, oppure null se il comando fallisce. */
export function git(args: string[], cwd: string): string | null {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    }).trimEnd();
  } catch {
    return null;
  }
}

/** Come `git`, ma un fallimento è un errore da mostrare all'utente. */
export function gitOrThrow(args: string[], cwd: string): string {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    }).trimEnd();
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    throw new PullminoError(`git ${args[0]} non riuscito: ${(err.stderr || err.message).trim()}`);
  }
}

export function repoRootOf(dir: string): string {
  const root = git(['rev-parse', '--show-toplevel'], dir);
  if (!root) throw new PullminoError(`${dir} non è dentro un repository git.`);
  return fs.realpathSync(root);
}

export const headShort = (root: string) => git(['rev-parse', '--short', 'HEAD'], root);
export const currentBranch = (root: string) => git(['rev-parse', '--abbrev-ref', 'HEAD'], root);
export const isAncestor = (root: string, commit: string) =>
  git(['merge-base', '--is-ancestor', commit, 'HEAD'], root) !== null;

export interface Commit {
  hash: string;
  date: string;
  author: string;
  subject: string;
}

/** Commit di un intervallo che toccano qualcosa fuori dalla memoria. */
export function commitsIn(root: string, rangeArgs: string[]): Commit[] {
  const out = git(
    ['log', '--format=%h%x09%cs%x09%an%x09%s', ...rangeArgs, '--', '.', ':(exclude).pullmino'],
    root,
  );
  if (!out) return [];
  return out
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [hash = '', date = '', author = '', ...rest] = line.split('\t');
      return { hash, date, author, subject: rest.join('\t') };
    });
}

/** Nome e email dell'autore configurati per il repo (null se mancano). */
export function gitIdentity(root: string): { name: string | null; email: string | null } {
  return {
    name: git(['config', 'user.name'], root) || null,
    email: git(['config', 'user.email'], root) || null,
  };
}
