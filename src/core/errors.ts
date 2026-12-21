/** Expected error, to show the user without a stack trace. */
export class PullminoError extends Error {
  constructor(message: string, readonly exitCode = 1) {
    super(message);
    this.name = 'PullminoError';
  }
}
