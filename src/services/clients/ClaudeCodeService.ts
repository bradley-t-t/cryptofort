import { spawnSync } from 'node:child_process';

const WINDOWS = process.platform === 'win32';

/** The command an MCP client starts the server with. Windows can only start npx through cmd. */
export const SERVER_COMMAND: readonly string[] = [
  ...(WINDOWS ? ['cmd', '/c'] : []),
  'npx',
  '-y',
  'cryptofort',
  'mcp',
];

function claude(args: string[]): number | null {
  // On Windows `claude` can be a .cmd file, which only a shell can start. Every argument is a
  // constant from this file, so there is nothing to quote.
  return spawnSync('claude', args, { stdio: 'ignore', shell: WINDOWS }).status;
}

/** Adds the server to Claude Code for every project. `absent` means Claude Code is not installed. */
export function connectClaudeCode(): 'added' | 'already there' | 'absent' | 'failed' {
  if (claude(['--version']) !== 0) return 'absent';
  if (claude(['mcp', 'get', 'cryptofort']) === 0) return 'already there';
  const added = claude(['mcp', 'add', '--scope', 'user', 'cryptofort', '--', ...SERVER_COMMAND]);
  return added === 0 ? 'added' : 'failed';
}
