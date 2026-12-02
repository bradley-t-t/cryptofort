import { timingSafeEqual, type webcrypto } from 'node:crypto';

export interface Sealed {
  ciphertext: string; // base64
  iv: string; // base64 (12 bytes)
  tag: string; // base64 (16 bytes)
  keyId: string;
}

export interface CryptoOptions {
  /** base64-encoded 32-byte active key */
  key: string;
  /** identifier stamped on newly sealed records; default 'default' */
  keyId?: string;
  /** optional map of keyId -> base64 key, for opening records sealed under old keys */
  keys?: Record<string, string>;
}

const KEY_BYTES = 32;
const IV_BYTES = 12;
const TAG_BYTES = 16;

export function generateKey(): string {
  const raw = new Uint8Array(KEY_BYTES);
  globalThis.crypto.getRandomValues(raw);
  return Buffer.from(raw).toString('base64');
}

function decodeKey(b64: string): Uint8Array {
  const raw = Buffer.from(b64, 'base64');
  if (raw.length !== KEY_BYTES) {
    throw new Error(`cryptofort: master key must decode to ${KEY_BYTES} bytes, got ${raw.length}`);
  }
  return new Uint8Array(raw);
}

// Web Crypto wants an ArrayBuffer-backed BufferSource; Node Buffers and the
// generic Uint8Array<ArrayBufferLike> don't satisfy that type. Copy into a
// standalone ArrayBuffer so the subtle calls typecheck across TS lib versions.
function toArrayBuffer(u: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(u.byteLength);
  new Uint8Array(copy).set(u);
  return copy;
}

// AES-GCM parameters for subtle.encrypt/decrypt. Declared here because
// @types/node 22 names this type AesGcmParams and 26 names it AeadParams.
interface GcmParams {
  name: 'AES-GCM';
  iv: ArrayBuffer;
  tagLength: number;
  additionalData?: ArrayBuffer;
}

// Build the AES-GCM parameters for seal and open. additionalData is set only
// when aad is given, so an undefined aad still means "no additionalData".
function gcmParams(iv: Uint8Array, aad?: string): GcmParams {
  const alg: GcmParams = {
    name: 'AES-GCM',
    iv: toArrayBuffer(iv),
    tagLength: TAG_BYTES * 8,
  };
  if (aad !== undefined) alg.additionalData = toArrayBuffer(new TextEncoder().encode(aad));
  return alg;
}

export class Crypto {
  private readonly activeKeyId: string;
  private readonly keys: Record<string, Uint8Array>;

  constructor(opts: CryptoOptions) {
    this.activeKeyId = opts.keyId ?? 'default';
    this.keys = {};
    const provided = opts.keys ?? { [this.activeKeyId]: opts.key };
    for (const [id, k] of Object.entries(provided)) this.keys[id] = decodeKey(k);
    const active = decodeKey(opts.key);
    const listed = this.keys[this.activeKeyId];
    if (!listed) {
      // Ensure the active key is present even if `keys` was passed without it.
      this.keys[this.activeKeyId] = active;
    } else if (!timingSafeEqual(listed, active)) {
      // A typo in a rotation config would otherwise seal new records under a
      // key the operator did not mean to use. Never print the keys themselves.
      throw new Error(
        `cryptofort: the key for keyId '${this.activeKeyId}' in keys differs from the active key`,
      );
    }
  }

  private async importKey(raw: Uint8Array): Promise<webcrypto.CryptoKey> {
    return globalThis.crypto.subtle.importKey('raw', toArrayBuffer(raw), 'AES-GCM', false, [
      'encrypt',
      'decrypt',
    ]);
  }

  /**
   * Seal plaintext. `aad` (additional authenticated data) is bound into the GCM
   * tag but not stored in the record; the caller must supply the same value to
   * open. The vault passes the credential's namespace+name so a sealed blob
   * cannot be moved to a different record without failing the tag check.
   */
  async seal(plaintext: string, aad?: string): Promise<Sealed> {
    const iv = new Uint8Array(IV_BYTES);
    globalThis.crypto.getRandomValues(iv);
    const key = await this.importKey(this.keys[this.activeKeyId]);
    const out = new Uint8Array(
      await globalThis.crypto.subtle.encrypt(
        gcmParams(iv, aad),
        key,
        toArrayBuffer(new TextEncoder().encode(plaintext)),
      ),
    );
    // Web Crypto appends the GCM tag to the ciphertext; split for separate columns.
    const ct = out.slice(0, out.length - TAG_BYTES);
    const tag = out.slice(out.length - TAG_BYTES);
    return {
      ciphertext: Buffer.from(ct).toString('base64'),
      iv: Buffer.from(iv).toString('base64'),
      tag: Buffer.from(tag).toString('base64'),
      keyId: this.activeKeyId,
    };
  }

  /** Open a sealed record. `aad` must match the value used to seal it. */
  async open(sealed: Sealed, aad?: string): Promise<string> {
    const raw = this.keys[sealed.keyId];
    if (!raw) throw new Error(`cryptofort: no key available for keyId '${sealed.keyId}'`);
    const key = await this.importKey(raw);
    const ct = Buffer.from(sealed.ciphertext, 'base64');
    const tag = Buffer.from(sealed.tag, 'base64');
    const iv = new Uint8Array(Buffer.from(sealed.iv, 'base64'));
    if (iv.length !== IV_BYTES) {
      throw new Error(`cryptofort: IV must decode to ${IV_BYTES} bytes, got ${iv.length}`);
    }
    if (tag.length !== TAG_BYTES) {
      throw new Error(`cryptofort: tag must decode to ${TAG_BYTES} bytes, got ${tag.length}`);
    }
    const combined = new Uint8Array(ct.length + tag.length);
    combined.set(ct, 0);
    combined.set(tag, ct.length);
    const plain = await globalThis.crypto.subtle.decrypt(
      gcmParams(iv, aad),
      key,
      toArrayBuffer(combined),
    );
    return new TextDecoder().decode(plain);
  }
}
