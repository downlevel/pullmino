import { PullminoError } from '../core/errors.js';
import { git, gitIdentity, gitOrThrow, headShort } from './git.js';

/**
 * Commits only the files in `.pullmino/`, with a message marked `[pullmino]`.
 * It never pushes and does not touch the other files waiting to be committed.
 */
export function commitMemory(root: string, message: string): { committed: boolean; hash: string | null } {
  const identity = gitIdentity(root);
  if (!identity.name || !identity.email) {
    throw new PullminoError(
      'git author not configured: the memory was written but not committed.\n' +
        'Set name and email (`git config --global user.name "First Last"`, `git config --global user.email …`) and commit again.',
    );
  }
  gitOrThrow(['add', '--', '.pullmino'], root);
  if (!git(['status', '--porcelain', '--', '.pullmino'], root)) return { committed: false, hash: null };
  const subject = message.startsWith('[pullmino]') ? message : `[pullmino] ${message}`;
  gitOrThrow(['commit', '-q', '-m', subject, '--', '.pullmino'], root);
  return { committed: true, hash: headShort(root) };
}
