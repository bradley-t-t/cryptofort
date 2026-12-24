import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import { UsageError } from '../../models/commands/UsageError.js';

/** Parses one command's arguments. A mistake is reported with the command's name. */
export function parseCommand<T extends ParseArgsConfig>(command: string, config: T) {
  try {
    return parseArgs(config);
  } catch (err) {
    throw new UsageError(`cryptofort ${command}: ${(err as Error).message}`);
  }
}

/** The one argument a command takes. */
export function onlyArgument(given: string[], problem: string): string {
  if (given.length !== 1 || given[0] === '') throw new UsageError(problem);
  return given[0];
}

/** Asks one question in the terminal. The answer is not shown when `hidden` is set. */
async function ask(question: string, hidden: boolean, cancelled: string): Promise<string> {
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  // The interface turns the terminal's own echo off, so it opens before anyone is asked to type.
  const prompt = createInterface({
    input: process.stdin,
    output: hidden ? silent : process.stderr,
    terminal: true,
  });
  if (hidden) process.stderr.write(question);
  else prompt.setPrompt(question);
  try {
    return await new Promise<string>((resolve, reject) => {
      prompt.once('line', resolve);
      prompt.once('SIGINT', () => prompt.close());
      prompt.once('close', () => reject(new Error(cancelled)));
      if (!hidden) prompt.prompt();
    });
  } finally {
    prompt.close();
    if (hidden) process.stderr.write('\n');
  }
}

/** Reads a secret without showing it: typed at a hidden prompt, or piped in whole. */
export async function readSecret(name: string): Promise<string> {
  if (!process.stdin.isTTY) return (await text(process.stdin)).replace(/\r?\n$/, '');
  const question = `Value for ${name} (hidden): `;
  return ask(question, true, 'cryptofort add: cancelled, nothing stored');
}

export async function confirmed(question: string, cancelled: string): Promise<boolean> {
  return /^y(es)?$/i.test((await ask(`${question} [y/N] `, false, cancelled)).trim());
}
