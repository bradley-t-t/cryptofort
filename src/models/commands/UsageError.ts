/** A command line that cannot be run as written. The message is the whole report. */
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}
