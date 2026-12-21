/** Errore previsto, da mostrare all'utente senza stack trace. */
export class PullminoError extends Error {
  constructor(message: string, readonly exitCode = 1) {
    super(message);
    this.name = 'PullminoError';
  }
}
