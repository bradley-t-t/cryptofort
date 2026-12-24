/** Thrown when a variable holds a value CryptoFort cannot use as configured. */
export class EnvValueError extends Error {
  /** The variable whose value was refused. */
  readonly variable: string;

  constructor(variable: string, message: string) {
    super(message);
    this.name = 'EnvValueError';
    this.variable = variable;
  }
}
