import { createHash } from 'node:crypto';
import type { CredentialStore } from '../../models/stores/CredentialStore.js';
import type { CredentialMeta, SealedRecord } from '../../models/credentials/SealedRecord.js';
import type { ListOptions, SearchOptions } from '../../models/credentials/CredentialInput.js';
import {
  type TextRow,
  metaFromText,
  recordFromText,
  toTextPatch,
  toTextRow,
} from '../../utils/stores/TextRowUtility.js';

/** One fixed-length key per namespace and name. Databases disagree on case, trailing spaces and how
 * long a key may be; a hash is compared the same way by all of them. */
function recordKey(namespace: string, name: string): string {
  return createHash('sha256').update(`${namespace}\u0000${name}`).digest('hex');
}

/** A store that keeps each credential as one row or document under its key. A subclass only moves
 * rows. Search and list filter here, on metadata alone, so every such store finds the same things. */
export abstract class KeyedStore implements CredentialStore {
  abstract init(): Promise<void>;
  /** Must fail when the key is taken, so two writers cannot overwrite each other's insert. */
  protected abstract insertRow(key: string, row: TextRow): Promise<void>;
  /** Changes only the given columns. Must do nothing when the row is gone, never bring it back. */
  protected abstract updateRow(key: string, patch: TextRow): Promise<void>;
  protected abstract readRow(key: string): Promise<TextRow | null>;
  /** Every row without its sealed columns. */
  protected abstract readMetaRows(): Promise<TextRow[]>;
  /** With `iv`, must delete only while the row still holds it, checked in the delete itself, and
   * return whether it did. Without `iv` the result means nothing. */
  protected abstract deleteRow(key: string, iv?: string): Promise<boolean>;
  /** Must check the expiry in the delete itself, so a credential renewed meanwhile is kept. */
  abstract removeExpired(now: string): Promise<number>;

  async insert(record: SealedRecord): Promise<void> {
    await this.insertRow(recordKey(record.namespace, record.name), toTextRow(record));
  }

  async update(namespace: string, name: string, patch: Partial<SealedRecord>): Promise<void> {
    const columns = toTextPatch(patch);
    if (Object.keys(columns).length > 0) await this.updateRow(recordKey(namespace, name), columns);
  }

  async findByName(namespace: string, name: string): Promise<SealedRecord | null> {
    const row = await this.readRow(recordKey(namespace, name));
    return row ? recordFromText(row) : null;
  }

  async searchMeta(query: string, opts: SearchOptions): Promise<CredentialMeta[]> {
    const wanted = query.toLowerCase();
    const found = (await this.readMetaRows())
      .map(metaFromText)
      .filter((meta) => !opts.namespace || meta.namespace === opts.namespace)
      .filter((meta) => (opts.tags ?? []).every((tag) => meta.tags.includes(tag)))
      .filter((meta) =>
        [meta.name, meta.description, meta.provider, ...meta.tags].some((value) =>
          (value ?? '').toLowerCase().includes(wanted),
        ),
      )
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return opts.limit ? found.slice(0, opts.limit) : found;
  }

  async listMeta(opts: ListOptions): Promise<CredentialMeta[]> {
    return this.searchMeta('', opts);
  }

  async remove(namespace: string, name: string): Promise<void> {
    await this.deleteRow(recordKey(namespace, name));
  }

  async removeUnchanged(namespace: string, name: string, readIv: string): Promise<boolean> {
    return this.deleteRow(recordKey(namespace, name), readIv);
  }

  async touchAccessed(namespace: string, name: string): Promise<void> {
    await this.update(namespace, name, { lastAccessedAt: new Date().toISOString() });
  }
}
