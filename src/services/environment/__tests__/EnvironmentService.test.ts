import { describe, it, expect, afterEach } from 'vitest';
import { EnvValueError } from '../../../models/environment/EnvValueError.js';
import { readEnv, requireEnv } from '../EnvironmentService.js';

const VAR = 'CRYPTOFORT_TEST_VALUE';

// Every Supabase key is a JWT with the same first eight characters, so a display that masks the
// rest puts its first bullet at index 8. Deriving the prefix lets anyone check that 8.
const TOKEN_PREFIX = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url').slice(0, 8);
const BULLET = '•';
const MASKED_KEY = TOKEN_PREFIX + BULLET.repeat(30);

function setEnv(value: string): void {
  process.env[VAR] = value;
}

afterEach(() => {
  delete process.env[VAR];
});

describe('readEnv', () => {
  it('returns the sanitized value', () => {
    setEnv('  "value-1"  ');
    expect(readEnv(VAR)).toBe('value-1');
  });

  it('treats unset and whitespace-only alike', () => {
    expect(readEnv(VAR)).toBeUndefined();
    setEnv('   ');
    expect(readEnv(VAR)).toBeUndefined();
  });

  it('keeps a filesystem path whole', () => {
    setEnv('/Users/someone/My Vaults/café/cryptofort.db');
    expect(readEnv(VAR, 'path')).toBe('/Users/someone/My Vaults/café/cryptofort.db');
  });
});

describe('requireEnv', () => {
  it('reports an unset variable by name', () => {
    expect(() => requireEnv(VAR)).toThrow(`cryptofort: ${VAR} is required`);
  });

  it('returns the value when it is set', () => {
    setEnv('value-1');
    expect(requireEnv(VAR)).toBe('value-1');
  });
});

// supabase-js puts the key into request headers as-is, so a masked U+2022 in it fails every call
// inside the HTTP client with an error that names no variable.
describe('a masked credential cannot reach a request header', () => {
  // Checks the whole accepted range, not one character: anything readEnv returns for a token must
  // fit in a header.
  it('accepts nothing that a header cannot carry', () => {
    const hostile = [
      MASKED_KEY,
      `value${BULLET}${BULLET}`,
      'value—dash',
      'value nbsp',
      'value\uFEFFbom',
      'value🔑',
      'valué',
      'value-ok',
      '  "value-quoted"  ',
      'value\r\nX-Injected: 1',
    ];
    const accepted: string[] = [];
    for (const value of hostile) {
      setEnv(value);
      let passed: string | undefined;
      try {
        passed = readEnv(VAR);
      } catch (err) {
        expect(err).toBeInstanceOf(EnvValueError);
        continue;
      }
      accepted.push(passed as string);
      expect(() => new Headers({ apikey: passed as string })).not.toThrow();
    }
    // Refusing everything would pass the check above but break the vault, so values with only
    // strippable noise must get through.
    expect(accepted).toEqual(['valuebom', 'value-ok', 'value-quoted']);
  });
});
