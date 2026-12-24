import { DEFAULT_NAMESPACE } from '../../constants/credentials/CredentialConstants.js';
import { UsageError } from '../../models/commands/UsageError.js';
import type { CredentialMapping, RunPlan } from '../../models/runs/RunPlan.js';

const VARIABLE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The variable a credential is read from when the command line names none. */
export function variableFor(name: string): string {
  const variable = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return /^[0-9]/.test(variable) ? `_${variable}` : variable;
}

/** Parse the arguments that follow `cryptofort run`. */
export function parseRunArgs(args: string[]): RunPlan {
  const split = args.indexOf('--');
  if (split === -1) {
    throw new UsageError('cryptofort run: put -- between the credentials and the command');
  }
  const command = args.slice(split + 1);
  if (command.length === 0) throw new UsageError('cryptofort run: nothing to run after --');

  let namespace = DEFAULT_NAMESPACE;
  let envFile: string | undefined;
  const mappings: CredentialMapping[] = [];
  const before = args.slice(0, split);
  for (let i = 0; i < before.length; i++) {
    const arg = before[i];
    const next = before[i + 1];
    const ns = readOption(arg, next, '--namespace', '-n');
    if (ns) {
      namespace = ns.value;
      if (ns.usedNext) i++;
      continue;
    }
    const file = readOption(arg, next, '--env-file');
    if (file) {
      envFile = file.value;
      if (file.usedNext) i++;
      continue;
    }
    if (arg.startsWith('-')) throw new UsageError(`cryptofort run: unknown option ${arg}`);
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg : arg.slice(0, eq);
    const variable = eq === -1 ? variableFor(arg) : arg.slice(eq + 1);
    if (!name) throw new UsageError(`cryptofort run: '${arg}' names no credential`);
    if (!VARIABLE.test(variable)) {
      throw new UsageError(
        `cryptofort run: '${variable}' is not an environment variable name (from '${arg}')`,
      );
    }
    // Two credentials into one variable would leave the command reading
    // whichever came last, which is a guess the command line did not make.
    if (mappings.some((m) => m.variable === variable)) {
      throw new UsageError(`cryptofort run: ${variable} is given more than one credential`);
    }
    mappings.push({ name, variable });
  }
  if (mappings.length === 0) {
    throw new UsageError('cryptofort run: name at least one credential before --');
  }
  return envFile === undefined
    ? { namespace, mappings, command }
    : { namespace, envFile, mappings, command };
}

/** Reads one option. Its value follows `=`, or is the next argument (then `usedNext` is true, so
 * the caller skips it). Undefined when `arg` is not this option. */
function readOption(
  arg: string,
  next: string | undefined,
  long: string,
  short?: string,
): { value: string; usedNext: boolean } | undefined {
  if (arg.startsWith(`${long}=`)) {
    return { value: arg.slice(long.length + 1) || missingValue(long), usedNext: false };
  }
  if (arg !== long && arg !== short) return undefined;
  if (!next || next.startsWith('-')) missingValue(long);
  return { value: next, usedNext: true };
}

function missingValue(option: string): never {
  throw new UsageError(`cryptofort run: ${option} needs a value`);
}
