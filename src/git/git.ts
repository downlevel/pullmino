import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { PullminoError } from '../core/errors.js';

/** Runs git and returns the output, or null if the command fails. */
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

/** Like `git`, but a failure is an error to show the user. */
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
    throw new PullminoError(`git ${args[0]} failed: ${(err.stderr || err.message).trim()}`);
  }
}

export function repoRootOf(dir: string): string {
  const root = git(['rev-parse', '--show-toplevel'], dir);
  if (!root) throw new PullminoError(`${dir} is not inside a git repository.`);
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

/** Commits in a range that touch something outside the memory. */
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

/** Author name and email configured for the repo (null if missing). */
export function gitIdentity(root: string): { name: string | null; email: string | null } {
  return {
    name: git(['config', 'user.name'], root) || null,
    email: git(['config', 'user.email'], root) || null,
  };
}
