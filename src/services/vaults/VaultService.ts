import { Crypto, type Sealed } from '../crypto/CryptoService.js';
import type { CredentialStore } from '../../models/stores/CredentialStore.js';
import {
  DEFAULT_NAMESPACE,
  type CredentialInput,
  type CredentialMeta,
  type ListOptions,
  type SealedRecord,
  type SealedSecret,
  type SearchOptions,
} from '../../models/credentials/Credential.js';

// Map between the crypto layer's Sealed shape and the record's secret columns.
function sealedFields(s: Sealed): SealedSecret {
  return { secretCiphertext: s.ciphertext, secretIv: s.iv, secretTag: s.tag, keyId: s.keyId };
}

function toSealed(r: SealedSecret): Sealed {
  return { ciphertext: r.secretCiphertext, iv: r.secretIv, tag: r.secretTag, keyId: r.keyId };
}

export interface VaultOptions {
  adapter: CredentialStore;
  crypto: Crypto;
  /**
   * Whether get() may open records sealed before AAD binding existed (sealed
   * without their namespace+name). Default true. When such a record opens,
   * get() reseals it under the active key, bound to the row it was read from,
   * and writes the new sealed fields back, so each old row is upgraded on its
   * first read. Once every row has been read or put since, set this to false:
   * a record that fails the bound open is then refused outright. An old
   * unbound ciphertext copied over another row is refused only if it was not
   * read before the switch; one that was read is now bound to that row and
   * stays readable there.
   */
  allowUnboundLegacy?: boolean;
}

export class Vault {
  private readonly adapter: CredentialStore;
  private readonly crypto: Crypto;
  private readonly allowUnboundLegacy: boolean;

  constructor(opts: VaultOptions) {
    this.adapter = opts.adapter;
    this.crypto = opts.crypto;
    this.allowUnboundLegacy = opts.allowUnboundLegacy ?? true;
  }

  // Bind each sealed secret to its namespace+name so a ciphertext cannot be
  // moved to another record (or namespace) without failing the GCM tag check.
  // The NUL separator keeps the pair unambiguous across identifier values.
  private aad(namespace: string, name: string): string {
    return `${namespace}\u0000${name}`;
  }

  // The AAD above is only unambiguous if neither part can contain NUL, so
  // refuse NUL in any name or namespace that addresses a single record.
  private checkIdentifiers(namespace: string, name: string): void {
    if (namespace.includes('\u0000')) {
      throw new Error('cryptofort: namespace must not contain a NUL character');
    }
    if (name.includes('\u0000')) {
      throw new Error('cryptofort: name must not contain a NUL character');
    }
  }

  // Store expiries in the same canonical UTC format as the other timestamps,
  // whatever offset or format the caller passed: SQLite compares the column as
  // text, so purge correctness depends on every value sorting chronologically.
  private normalizeExpiry(value: string): string {
    const t = Date.parse(value);
    if (Number.isNaN(t)) {
      throw new Error(`cryptofort: invalid expiresAt timestamp: ${value}`);
    }
    return new Date(t).toISOString();
  }

  private isExpired(meta: CredentialMeta): boolean {
    return meta.expiresAt !== null && Date.parse(meta.expiresAt) <= Date.now();
  }

  async put(input: CredentialInput): Promise<void> {
    const namespace = input.namespace ?? DEFAULT_NAMESPACE;
    this.checkIdentifiers(namespace, input.name);
    const sealed = await this.crypto.seal(input.secret, this.aad(namespace, input.name));
    const now = new Date().toISOString();
    const expiresAt = input.expiresAt == null ? null : this.normalizeExpiry(input.expiresAt);
    const existing = await this.adapter.findByName(namespace, input.name);
    if (existing) {
      if (this.isExpired(existing)) {
        // The old record's time already came up, so it must not leak anything
        // into its successor: replace it wholesale rather than let a stale
        // expiry (or description, tags, …) ride along and kill the new secret.
        await this.adapter.remove(namespace, input.name);
      } else {
        const patch: Partial<SealedRecord> = {
          ...sealedFields(sealed),
          updatedAt: now,
        };
        if (input.description !== undefined) patch.description = input.description;
        if (input.tags !== undefined) patch.tags = input.tags;
        if (input.provider !== undefined) patch.provider = input.provider;
        if (input.metadata !== undefined) patch.metadata = input.metadata;
        if (input.expiresAt !== undefined) patch.expiresAt = expiresAt;
        await this.adapter.update(namespace, input.name, patch);
        return;
      }
    }
    const record: SealedRecord = {
      id: globalThis.crypto.randomUUID(),
      namespace,
      name: input.name,
      description: input.description ?? null,
      tags: input.tags ?? [],
      provider: input.provider ?? null,
      metadata: input.metadata ?? {},
      createdAt: now,
      updatedAt: now,
      lastAccessedAt: null,
      expiresAt,
      ...sealedFields(sealed),
    };
    await this.adapter.insert(record);
  }

  async get(name: string, opts: { namespace?: string } = {}): Promise<string | null> {
    const namespace = opts.namespace ?? DEFAULT_NAMESPACE;
    this.checkIdentifiers(namespace, name);
    const record = await this.adapter.findByName(namespace, name);
    if (!record) return null;
    if (this.isExpired(record)) {
      // The expiry has passed, so this read is the moment the record dies:
      // delete it now rather than hand out a secret that a purge merely
      // hasn't reached yet.
      await this.adapter.remove(namespace, name);
      return null;
    }
    const sealed = toSealed(record);
    const aad = this.aad(namespace, name);
    let secret: string;
    try {
      secret = await this.crypto.open(sealed, aad);
    } catch (err) {
      if (!this.allowUnboundLegacy) throw err;
      // Records written before AAD binding was introduced were sealed without
      // it; fall back so existing secrets stay readable. If that second open
      // fails too, its error propagates.
      secret = await this.crypto.open(sealed);
      // It opened, so upgrade the row now: reseal with the binding under the
      // active key and write back only the sealed fields. This is best effort;
      // if the write fails the secret is still returned and the row stays
      // unbound until the next read or put.
      try {
        const resealed = await this.crypto.seal(secret, aad);
        await this.adapter.update(namespace, name, sealedFields(resealed));
      } catch {
        // Ignore: the upgrade is retried on the next read.
      }
    }
    await this.adapter.touchAccessed(namespace, name);
    return secret;
  }

  // search/list drop expired rows that no purge has reached yet, so an expiry
  // takes effect the instant it passes even though the delete itself is lazy.
  async search(query: string, opts: SearchOptions = {}): Promise<CredentialMeta[]> {
    const hits = await this.adapter.searchMeta(query, opts);
    return hits.filter((m) => !this.isExpired(m));
  }

  async list(opts: ListOptions = {}): Promise<CredentialMeta[]> {
    const list = await this.adapter.listMeta(opts);
    return list.filter((m) => !this.isExpired(m));
  }

  /** Delete every credential whose expiry has passed. Returns how many were deleted. */
  async purgeExpired(): Promise<number> {
    return this.adapter.removeExpired(new Date().toISOString());
  }

  // Answers whether a record was actually there, because deleting is the one
  // operation with nothing to check afterwards: a mistyped name removes nothing
  // and looks exactly like a removal that worked.
  async remove(name: string, opts: { namespace?: string } = {}): Promise<boolean> {
    const namespace = opts.namespace ?? DEFAULT_NAMESPACE;
    this.checkIdentifiers(namespace, name);
    const existing = await this.adapter.findByName(namespace, name);
    if (!existing) {
      return false;
    }
    await this.adapter.remove(namespace, name);
    return true;
  }
}
