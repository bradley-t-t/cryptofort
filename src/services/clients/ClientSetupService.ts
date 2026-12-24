import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

const WINDOWS = process.platform === 'win32';

// Without a tag, npx keeps starting the first version it ever downloaded. Windows can only start
// npx through cmd.
const SERVER = [
  ...(WINDOWS ? ['cmd', '/c'] : []),
  'npx',
  '-y',
  'cryptofort@latest',
  'mcp',
] as const;
const [command, ...args] = SERVER;

/** The entry for a client that keeps its servers in a JSON file. */
export const SERVER_ENTRY = { type: 'stdio', command, args };

type Outcome = 'added' | 'already there' | 'absent' | 'failed';

export interface ClientResult {
  client: string;
  outcome: Outcome;
}

function succeeds(program: string, given: readonly string[]): boolean {
  // On Windows these can be .cmd files, which only a shell can start. Every argument is a constant
  // from this file, so there is nothing to quote.
  return spawnSync(program, given, { stdio: 'ignore', shell: WINDOWS }).status === 0;
}

/** Adds the server through the client's own command line. */
function throughCommand(program: string, options: string[]): Outcome {
  if (!succeeds(program, ['--version'])) return 'absent';
  if (succeeds(program, ['mcp', 'get', 'cryptofort'])) return 'already there';
  const added = succeeds(program, ['mcp', 'add', ...options, 'cryptofort', '--', ...SERVER]);
  return added ? 'added' : 'failed';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Adds the server to a client's JSON file and keeps everything else in it. A file that is not
 * plain JSON, such as one with comments, is left alone. */
function throughFile(given: string, entry: object): Outcome {
  try {
    const path = existsSync(given) ? realpathSync(given) : given;
    const text = existsSync(path) ? readFileSync(path, 'utf8').replace(/^\uFEFF/, '') : '';
    const config: unknown = text.trim() ? JSON.parse(text) : {};
    if (!isObject(config)) return 'failed';
    const servers = config.mcpServers ?? {};
    if (!isObject(servers)) return 'failed';
    if ('cryptofort' in servers) return 'already there';
    config.mcpServers = { ...servers, cryptofort: entry };
    mkdirSync(dirname(path), { recursive: true });
    // Written beside the file and moved over it, so the client never reads half a file.
    const draft = `${path}.${process.pid}`;
    const mode = existsSync(path) ? statSync(path).mode & 0o777 : 0o600;
    writeFileSync(draft, `${JSON.stringify(config, null, 2)}\n`, { mode, flag: 'wx' });
    renameSync(draft, path);
    return 'added';
  } catch {
    return 'failed';
  }
}

/** Connects the server, for every project, to each supported client on this computer. */
export function connectClients(): ClientResult[] {
  const home = homedir();
  const copilot = process.env.COPILOT_HOME || join(home, '.copilot');
  const cursor = join(home, '.cursor');
  const hasVSCode = existsSync(copilot) || existsSync(join(home, '.vscode'));
  return [
    { client: 'Claude Code', outcome: throughCommand('claude', ['--scope', 'user']) },
    { client: 'Codex', outcome: throughCommand('codex', []) },
    {
      client: 'Cursor',
      outcome: existsSync(cursor) ? throughFile(join(cursor, 'mcp.json'), SERVER_ENTRY) : 'absent',
    },
    {
      client: 'VS Code',
      outcome: hasVSCode
        ? throughFile(join(copilot, 'mcp-config.json'), { ...SERVER_ENTRY, tools: ['*'] })
        : 'absent',
    },
  ];
}
