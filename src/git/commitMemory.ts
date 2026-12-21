import { PullminoError } from '../core/errors.js';
import { git, gitIdentity, gitOrThrow, headShort } from './git.js';

/**
 * Committa solo i file di `.pullmino/`, con un messaggio marcato `[pullmino]`.
 * Non fa mai push e non tocca gli altri file in attesa di commit.
 */
export function commitMemory(root: string, message: string): { committed: boolean; hash: string | null } {
  const identity = gitIdentity(root);
  if (!identity.name || !identity.email) {
    throw new PullminoError(
      'autore git non configurato: la memoria è stata scritta ma non committata.\n' +
        'Imposta nome e email (`git config --global user.name "Nome Cognome"`, `git config --global user.email …`) e ripeti il commit.',
    );
  }
  gitOrThrow(['add', '--', '.pullmino'], root);
  if (!git(['status', '--porcelain', '--', '.pullmino'], root)) return { committed: false, hash: null };
  const subject = message.startsWith('[pullmino]') ? message : `[pullmino] ${message}`;
  gitOrThrow(['commit', '-q', '-m', subject, '--', '.pullmino'], root);
  return { committed: true, hash: headShort(root) };
}
