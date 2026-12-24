import { spawn } from 'node:child_process';
import type { Vault } from '../vaults/VaultService.js';
import type { RunPlan } from '../../models/runs/RunPlan.js';

/** One or more named credentials the vault does not hold, so nothing was run. */
export class MissingCredentialError extends Error {
  readonly names: string[];
  readonly namespace: string;

  constructor(names: string[], namespace: string) {
    const list = names.map((n) => `'${n}'`).join(', ');
    super(
      `cryptofort run: the vault holds no ${list} in namespace '${namespace}', or it has ` +
        `expired, so nothing was run`,
    );
    this.name = 'MissingCredentialError';
    this.names = names;
    this.namespace = namespace;
  }
}

/** Decrypts every named credential, keyed by its variable. All or nothing: a command missing a value
 * fails later or falls back to a default, so this throws MissingCredentialError naming each one. */
export async function resolveCredentials(
  vault: Vault,
  plan: RunPlan,
): Promise<Record<string, string>> {
  const secrets: Record<string, string> = {};
  const missing: string[] = [];
  for (const { name, variable } of plan.mappings) {
    const secret = await vault.get(name, { namespace: plan.namespace });
    if (secret === null) missing.push(name);
    else secrets[variable] = secret;
  }
  if (missing.length > 0) throw new MissingCredentialError(missing, plan.namespace);
  return secrets;
}

/** This process's environment minus what opens the vault (`CRYPTOFORT_*`, the Supabase service-role
 * key), so the command cannot read other credentials. Named credentials go on last, so they win. */
export function childEnv(
  base: NodeJS.ProcessEnv,
  secrets: Record<string, string>,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (key.startsWith('CRYPTOFORT_') || key === 'SUPABASE_SERVICE_ROLE_KEY') continue;
    env[key] = value;
  }
  return { ...env, ...secrets };
}

/** How the command ended: an exit code, or the signal that stopped it. */
interface RunResult {
  code: number | null;
  signal: NodeJS.Signals | null;
}

// The terminal already sends Ctrl-C and Ctrl-\ to the command; sending them again means "stop now"
// to many programs, so they are only held off. A signal to this process alone is passed on.
const HELD = ['SIGINT', 'SIGQUIT'] as const;
const FORWARDED = ['SIGTERM', 'SIGHUP'] as const;

/** Runs the command with the given environment, sharing this process's stdio. Throws the spawn
 * error (ENOENT, EACCES, …) when the command cannot start. */
export function runCommand(command: string[], env: NodeJS.ProcessEnv): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command[0], command.slice(1), { stdio: 'inherit', env });
    const hold = (): void => {};
    const forward = (signal: NodeJS.Signals) => (): void => {
      child.kill(signal);
    };
    const handlers: [NodeJS.Signals, () => void][] = [
      ...HELD.map((s): [NodeJS.Signals, () => void] => [s, hold]),
      ...FORWARDED.map((s): [NodeJS.Signals, () => void] => [s, forward(s)]),
    ];
    for (const [signal, handler] of handlers) process.on(signal, handler);
    let settled = false;
    const settle = (): boolean => {
      if (settled) return false;
      settled = true;
      for (const [signal, handler] of handlers) process.off(signal, handler);
      return true;
    };
    child.on('error', (err) => {
      if (settle()) reject(err);
    });
    child.on('exit', (code, signal) => {
      if (settle()) resolve({ code, signal });
    });
  });
}
