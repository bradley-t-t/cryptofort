import { describe, it, expect } from 'vitest';
import { EnvValueError } from '../../../models/environment/EnvValueError.js';
import { assertHeaderSafe, sanitizeEnvValue } from '../EnvironmentUtility.js';

const VAR = 'CRYPTOFORT_TEST_VALUE';

// Every Supabase key is a JWT with the same first eight characters, so a display that masks the
// rest puts its first bullet at index 8. Deriving the prefix lets anyone check that 8.
const TOKEN_PREFIX = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url').slice(0, 8);
const BULLET = '•';
const MASKED_KEY = TOKEN_PREFIX + BULLET.repeat(30);

describe('sanitizeEnvValue', () => {
  it('drops surrounding whitespace and a trailing newline', () => {
    expect(sanitizeEnvValue('  value-1\n')).toBe('value-1');
  });

  it('drops a matched pair of quotes left by a .env file', () => {
    expect(sanitizeEnvValue('"value-1"')).toBe('value-1');
    expect(sanitizeEnvValue("'value-1'")).toBe('value-1');
  });

  it('keeps quotes that are part of the value rather than around it', () => {
    expect(sanitizeEnvValue('"value-1')).toBe('"value-1');
    expect(sanitizeEnvValue('va"lu"e-1')).toBe('va"lu"e-1');
  });

  it('drops invisible characters that survive a copy', () => {
    expect(sanitizeEnvValue('\uFEFFval\u200Bue-1')).toBe('value-1');
  });
});

describe('assertHeaderSafe', () => {
  it('accepts the shapes a credential actually takes', () => {
    for (const value of [
      `${TOKEN_PREFIX}aBc123-_xyz`,
      `${TOKEN_PREFIX}.aBc123.dEf456`,
      'https://project-ref.supabase.co',
      'postgresql://reader@db.example.co:5432/postgres?sslmode=require',
      Buffer.alloc(32, 7).toString('base64'),
    ]) {
      expect(() => assertHeaderSafe(VAR, value)).not.toThrow();
    }
  });

  it('refuses every character that cannot be a header byte', () => {
    for (const value of [
      `value${BULLET}`, // mask glyph
      'value—1', // em dash
      'value’s', // smart quote
      'value\u00A01', // non-breaking space
      'valué-1', // latin-1 but not ASCII
      'value🔑', // astral: a key emoji
      'value\r\nX-Injected: 1', // request splitting
      'value 1', // interior space
    ]) {
      expect(() => assertHeaderSafe(VAR, value)).toThrow(EnvValueError);
    }
  });

  it('names the variable, the character, and where it sits', () => {
    expect(() => assertHeaderSafe('SUPABASE_SERVICE_ROLE_KEY', MASKED_KEY)).toThrow(
      /SUPABASE_SERVICE_ROLE_KEY.*U\+2022.*index 8/s,
    );
  });

  it('tells a masked value apart from a stray character', () => {
    expect(() => assertHeaderSafe(VAR, MASKED_KEY)).toThrow(/masked/);
    expect(() => assertHeaderSafe(VAR, 'value—1')).not.toThrow(/masked/);
  });

  it('reports an astral character as itself rather than as its surrogate', () => {
    expect(() => assertHeaderSafe(VAR, 'value🔑')).toThrow(/U\+1F511/);
  });
});
