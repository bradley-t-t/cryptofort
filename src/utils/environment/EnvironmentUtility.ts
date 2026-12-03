// Values are checked as they enter the process: several go straight into HTTP headers, where one
// character above U+00FF makes fetch throw an error that names nothing useful.

/** `token`: credentials, URLs and ids, which can reach a header or a connection string. `path`: file
 * locations, where spaces and accents are normal. */
type EnvValueKind = 'token' | 'path';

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

// The byte-order mark and the zero-width family: characters that render as
// nothing, survive a copy, and turn an otherwise correct key into a wrong one.
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g;

// Characters a UI shows in place of a hidden secret. A value holding one was copied from the masked
// display, not the real value, so it gets its own message.
const MASK_GLYPHS = new Set(['•', '·', '∙', '●', '○', '▪', '⁃']);

const MIN_PRINTABLE = 0x21;
const MAX_PRINTABLE = 0x7e;

function codePointName(code: number): string {
  return `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
}

/** Removes what a value picks up on its way into the environment: outer whitespace, one matched pair
 * of quotes and invisible characters. None of these can be meant. */
export function sanitizeEnvValue(raw: string): string {
  let value = raw.replace(INVISIBLE, '').trim();
  const first = value[0];
  if (value.length >= 2 && (first === '"' || first === "'") && value.endsWith(first)) {
    value = value.slice(1, -1).trim();
  }
  return value;
}

/** Throws EnvValueError, naming the character and its position, when a value holds anything outside
 * printable ASCII (U+0021 to U+007E), which cannot go into a header or a connection string. */
export function assertHeaderSafe(variable: string, value: string): void {
  // The index counts UTF-16 units, as fetch reports it; the code point is read whole so an emoji is
  // named as itself, not as half of a surrogate pair.
  for (let i = 0; i < value.length; i++) {
    const code = value.codePointAt(i) as number;
    if (code >= MIN_PRINTABLE && code <= MAX_PRINTABLE) continue;
    if (MASK_GLYPHS.has(String.fromCodePoint(code))) {
      throw new EnvValueError(
        variable,
        `cryptofort: ${variable} holds a masked value, not a credential: ${codePointName(code)} ` +
          `at index ${i} is the character a display substitutes for the part of a secret it hides. ` +
          `Copy the value itself from its source rather than the masked display, and set it again.`,
      );
    }
    throw new EnvValueError(
      variable,
      `cryptofort: ${variable} contains ${codePointName(code)} at index ${i}, which cannot be ` +
        `sent in an HTTP header or a connection string. Only printable ASCII (U+0021 to U+007E) ` +
        `is accepted; check the value for a line break, a non-breaking space, a smart quote, or ` +
        `another character introduced by the paste.`,
    );
  }
}

/** Reads one variable, cleaned and checked for its kind; undefined when unset or only noise. Throws
 * EnvValueError when a `token` value is not printable ASCII. */
export function readEnv(variable: string, kind: EnvValueKind = 'token'): string | undefined {
  const raw = process.env[variable];
  if (raw === undefined) return undefined;
  const value = sanitizeEnvValue(raw);
  if (value === '') return undefined;
  if (kind === 'token') assertHeaderSafe(variable, value);
  return value;
}

/** Like readEnv, but also throws when the variable is unset or empty. */
export function requireEnv(variable: string, kind: EnvValueKind = 'token'): string {
  const value = readEnv(variable, kind);
  if (value === undefined) throw new Error(`cryptofort: ${variable} is required`);
  return value;
}
