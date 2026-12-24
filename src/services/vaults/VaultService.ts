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

const MAX_PUT_ATTEMPTS = 5;

function sealedFields(s: Sealed): SealedSecret {
  return { secretCiphertext: s.ciphertext, secretIv: s.iv, secretTag: s.tag, keyId: s.keyId };
}

function toSealed(r: SealedSecret): Sealed {
  return { ciphertext: r.secretCiphertext, iv: r.secretIv, tag: r.secretTag, keyId: r.keyId };
}

export interface VaultOptions {
  adapter: CredentialStore;
  crypto: Crypto;
  /** Lets get() open records sealed before name binding. It binds them if the store has `reseal`;
   * otherwise only the next put does. Default true; false refuses unbound records. */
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

  /** Creates or updates one credential. With `replace: false` a live one is left alone. Returns
   * whether the credential was stored. */
  async put(input: CredentialInput, opts: { replace?: boolean } = {}): Promise<boolean> {
    const namespace = input.namespace ?? DEFAULT_NAMESPACE;
    this.checkIdentifiers(namespace, input.name);
    const sealed = sealedFields(
      await this.crypto.seal(input.secret, this.aad(namespace, input.name)),
    );
    const now = new Date().toISOString();
    const expiresAt = input.expiresAt == null ? null : this.normalizeExpiry(input.expiresAt);
    const record = this.newRecord(input, namespace, sealed, now, expiresAt);
    const patch = this.updatePatch(input, sealed, now, expiresAt);
    for (let attempt = 0; attempt < MAX_PUT_ATTEMPTS; attempt++) {
      const existing = await this.adapter.findByName(namespace, input.name);
      if (existing && !this.isExpired(existing)) {
        if (opts.replace === false) return false;
        await this.adapter.update(namespace, input.name, patch);
        // The record can be deleted, or reach its old expiry, between the read and the update. Only a
        // live one counts as stored.
        const stored = await this.adapter.findByName(namespace, input.name);
        if (stored && !this.isExpired(stored)) return true;
        continue;
      }
      // An expired record is replaced whole, so its old expiry cannot kill the new secret. Deleting
      // by expiry, not by name, keeps a secret stored since the read.
      if (existing) await this.adapter.removeExpired(new Date().toISOString());
      if (await this.insertUnlessTaken(record)) return true;
    }
    throw new Error(
      `cryptofort: ${input.name} was not stored because other writers kept changing it. Try again`,
    );
  }

  private newRecord(
    input: CredentialInput,
    namespace: string,
    sealed: SealedSecret,
    now: string,
    expiresAt: string | null,
  ): SealedRecord {
    return {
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
      ...sealed,
    };
  }

  // Leaves out every field the input omits, so an update keeps its stored value.
  private updatePatch(
    input: CredentialInput,
    sealed: SealedSecret,
    now: string,
    expiresAt: string | null,
  ): Partial<SealedRecord> {
    const patch: Partial<SealedRecord> = { ...sealed, updatedAt: now };
    if (input.description !== undefined) patch.description = input.description;
    if (input.tags !== undefined) patch.tags = input.tags;
    if (input.provider !== undefined) patch.provider = input.provider;
    if (input.metadata !== undefined) patch.metadata = input.metadata;
    if (input.expiresAt !== undefined) patch.expiresAt = expiresAt;
    return patch;
  }

  // Returns false when another writer took the name first. Stores report a taken name in different
  // ways, so a failed insert counts as taken only if the record is there.
  private async insertUnlessTaken(record: SealedRecord): Promise<boolean> {
    try {
      await this.adapter.insert(record);
      return true;
    } catch (err) {
      if (!(await this.adapter.findByName(record.namespace, record.name))) throw err;
      return false;
    }
  }

  async get(name: string, opts: { namespace?: string } = {}): Promise<string | null> {
    const namespace = opts.namespace ?? DEFAULT_NAMESPACE;
    this.checkIdentifiers(namespace, name);
    const record = await this.adapter.findByName(namespace, name);
    if (!record) return null;
    if (this.isExpired(record)) {
      // Delete by expiry, not by name, so a secret stored since the read is kept.
      await this.adapter.removeExpired(new Date().toISOString());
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
      await this.bindToName(record, secret, aad);
    }
    await this.adapter.touchAccessed(namespace, name);
    return secret;
  }

  // Best effort: if the write fails, get() still returns the secret and the next read tries again.
  private async bindToName(record: SealedRecord, secret: string, aad: string): Promise<void> {
    if (!this.adapter.reseal) return;
    try {
      const resealed = sealedFields(await this.crypto.seal(secret, aad));
      await this.adapter.reseal(record.namespace, record.name, record.secretIv, resealed);
    } catch {
      // Ignore: the upgrade is retried on the next read.
    }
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

  /** Returns whether a record was deleted: a mistyped name removes nothing and otherwise looks
   * exactly like a delete that worked. With `updatedAt`, as search and list give it, a record that
   * has changed or expired since is kept. */
  async remove(
    name: string,
    opts: { namespace?: string; updatedAt?: string } = {},
  ): Promise<boolean> {
    const namespace = opts.namespace ?? DEFAULT_NAMESPACE;
    this.checkIdentifiers(namespace, name);
    const existing = await this.adapter.findByName(namespace, name);
    if (!existing) {
      return false;
    }
    if (opts.updatedAt !== undefined) {
      // Compares instants, because the Postgres driver returns Date objects where others give text.
      const sameVersion =
        new Date(existing.updatedAt).getTime() === new Date(opts.updatedAt).getTime();
      if (!sameVersion || this.isExpired(existing)) return false;
      if (this.adapter.removeUnchanged) {
        return this.adapter.removeUnchanged(namespace, name, existing.secretIv);
      }
    }
    await this.adapter.remove(namespace, name);
    return true;
  }
}
