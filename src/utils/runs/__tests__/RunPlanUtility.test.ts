import { describe, it, expect } from 'vitest';
import { parseRunArgs, variableFor } from '../RunPlanUtility.js';
import { UsageError } from '../../../models/commands/UsageError.js';

describe('variableFor', () => {
  it('upper-cases a credential name and turns separators into underscores', () => {
    expect(variableFor('stripe-secret-key')).toBe('STRIPE_SECRET_KEY');
    expect(variableFor('db.url/primary')).toBe('DB_URL_PRIMARY');
  });

  it('never yields a name that starts with a digit', () => {
    expect(variableFor('1password-token')).toBe('_1PASSWORD_TOKEN');
  });
});

describe('parseRunArgs', () => {
  it('maps named and derived variables and keeps the command whole', () => {
    expect(
      parseRunArgs(['db-url=DATABASE_URL', 'stripe-key', '--', 'node', 'a.js', '--x']),
    ).toEqual({
      namespace: 'default',
      mappings: [
        { name: 'db-url', variable: 'DATABASE_URL' },
        { name: 'stripe-key', variable: 'STRIPE_KEY' },
      ],
      command: ['node', 'a.js', '--x'],
    });
  });

  it('reads the namespace in both spellings', () => {
    expect(parseRunArgs(['--namespace', 'staging', 'k', '--', 'x']).namespace).toBe('staging');
    expect(parseRunArgs(['--namespace=prod', 'k', '--', 'x']).namespace).toBe('prod');
    expect(parseRunArgs(['-n', 'qa', 'k', '--', 'x']).namespace).toBe('qa');
  });

  it('reads an env file in both spellings', () => {
    expect(parseRunArgs(['--env-file', '/v.env', 'k', '--', 'x']).envFile).toBe('/v.env');
    expect(parseRunArgs(['--env-file=/v.env', 'k', '--', 'x']).envFile).toBe('/v.env');
    expect(parseRunArgs(['k', '--', 'x'])).not.toHaveProperty('envFile');
  });

  it('leaves everything after the first -- to the command', () => {
    expect(parseRunArgs(['k', '--', 'sh', '-c', 'echo --', '--']).command).toEqual([
      'sh',
      '-c',
      'echo --',
      '--',
    ]);
  });

  it.each([
    [['k', 'echo'], 'put --'],
    [['k', '--'], 'nothing to run'],
    [['--', 'echo'], 'at least one credential'],
    [['--namespace', '--', 'echo'], 'needs a value'],
    [['--env-file', 'k'], 'put --'],
    [['--env-file=', 'k', '--', 'echo'], 'needs a value'],
    [['-n', '--env-file', 'v', 'k', '--', 'echo'], 'needs a value'],
    [['--verbose', 'k', '--', 'echo'], 'unknown option'],
    [['k=1BAD', '--', 'echo'], 'not an environment variable name'],
    [['=VAR', '--', 'echo'], 'names no credential'],
    [['a=X', 'b=X', '--', 'echo'], 'more than one credential'],
  ])('refuses %j', (args, message) => {
    expect(() => parseRunArgs(args)).toThrow(UsageError);
    expect(() => parseRunArgs(args)).toThrow(message);
  });
});
