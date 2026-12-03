import { Crypto, type Sealed } from '../crypto/CryptoService.js';
import type { CredentialStore } from '../../models/stores/CredentialStore.js';
import type {
  CredentialMeta,
  SealedRecord,
  SealedSecret,
} from '../../models/credentials/SealedRecord.js';
import type {
  CredentialInput,
  ListOptions,
  SearchOptions,
} from '../../models/credentials/CredentialInput.js';
import { DEFAULT_NAMESPACE } from '../../constants/credentials/CredentialConstants.js';

function sealedFields(s: Sealed): SealedSecret {
  return { secretCiphertext: s.ciphertext, secretIv: s.iv, secretTag: s.tag, keyId: s.keyId };
}

function toSealed(r: SealedSecret): Sealed {
  return { ciphertext: r.secretCiphertext, iv: r.secretIv, tag: r.secretTag, keyId: r.keyId };
}

export interface VaultOptions {
  adapter: CredentialStore;
  crypto: Crypto;
  /** Lets get() open records sealed before name binding, and reseal them bound on that first read.
   * Default true; set false once every record has been read or put, to refuse unbound ones. */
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

  // Binds each secret to its namespace and name, so a ciphertext moved to another record fails the
  // tag check. The NUL between them keeps the pair unambiguous.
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

  // Expiries use the same canonical UTC form as other timestamps: SQLite compares them as text, so
  // purging only works if every value sorts in time order.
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
        // The old record already expired, so replace it whole: its stale expiry, description or tags
        // must not carry over and kill the new secret.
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
      // Expired: delete it now instead of handing out a secret the purge has not reached yet.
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
      // Records sealed before name binding have no AAD, so try again without it. If that also fails,
      // its error goes up.
      secret = await this.crypto.open(sealed);
      // It opened, so reseal it with the binding and write back only the sealed fields. Best
      // effort: if the write fails, the secret is still returned and the next read tries again.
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

  // Returns whether a record was there: a mistyped name removes nothing and otherwise looks exactly
  // like a delete that worked.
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
