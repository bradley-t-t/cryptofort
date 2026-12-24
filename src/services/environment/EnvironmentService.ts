import { assertHeaderSafe, sanitizeEnvValue } from '../../utils/environment/EnvironmentUtility.js';

/** `token`: credentials, URLs and ids, which can reach a header or a connection string. `path`: file
 * locations, where spaces and accents are normal. */
type EnvValueKind = 'token' | 'path';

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
