import { COLUMNS, META_COLUMNS, type TextRow } from '../../utils/stores/TextRowUtility.js';
import { KeyedStore } from './KeyedStoreService.js';

/** The part of a connected `redis` client used here. */
export interface RedisClient {
  sendCommand(args: string[]): Promise<unknown>;
}

// The braces put every key in one slot, which Redis Cluster requires of a script that uses several.
const PREFIX = '{cryptofort}:credential:';
// The keys in use, so listing the vault never walks everything else the server holds.
const INDEX = '{cryptofort}:credentials';

// Each script runs whole, so no other client sees or makes a change halfway through.
const INSERT = `if redis.call('exists', KEYS[1]) == 1 then return redis.error_reply('cryptofort: this credential already exists') end
redis.call('hset', KEYS[1], unpack(ARGV))
return redis.call('sadd', KEYS[2], KEYS[1])`;
const UPDATE = `if redis.call('exists', KEYS[1]) == 0 then return 0 end
return redis.call('hset', KEYS[1], unpack(ARGV))`;
const REMOVE = `if ARGV[1] and redis.call('hget', KEYS[1], 'secret_iv') ~= ARGV[1] then return 0 end
redis.call('srem', KEYS[2], KEYS[1])
return redis.call('del', KEYS[1])`;
const REMOVE_EXPIRED = `local expiry = redis.call('hget', KEYS[1], 'expires_at')
if not expiry or expiry == 'null' or expiry > ARGV[1] then return 0 end
redis.call('srem', KEYS[2], KEYS[1])
return redis.call('del', KEYS[1])`;

/** Redis and Valkey. Values are kept as JSON, because a hash field cannot hold null. */
export class RedisAdapter extends KeyedStore {
  constructor(private readonly client: RedisClient) {
    super();
  }

  async init(): Promise<void> {
    await this.client.sendCommand(['PING']);
  }

  private async script(source: string, key: string, values: string[] = []): Promise<unknown> {
    return this.client.sendCommand(['EVAL', source, '2', key, INDEX, ...values]);
  }

  private fields(row: TextRow): string[] {
    return Object.entries(row).flatMap(([column, value]) => [column, JSON.stringify(value)]);
  }

  protected async insertRow(key: string, row: TextRow): Promise<void> {
    await this.script(INSERT, PREFIX + key, this.fields(row));
  }

  protected async updateRow(key: string, patch: TextRow): Promise<void> {
    await this.script(UPDATE, PREFIX + key, this.fields(patch));
  }

  private async read(key: string, columns: readonly string[]): Promise<TextRow | null> {
    const values = (await this.client.sendCommand(['HMGET', key, ...columns])) as (string | null)[];
    if (values.every((value) => value === null)) return null;
    return Object.fromEntries(
      columns.map((column, i) => [column, JSON.parse(values[i] ?? 'null') as string | null]),
    );
  }

  protected async readRow(key: string): Promise<TextRow | null> {
    return this.read(PREFIX + key, COLUMNS);
  }

  protected async readMetaRows(): Promise<TextRow[]> {
    const keys = (await this.client.sendCommand(['SMEMBERS', INDEX])) as string[];
    const rows = await Promise.all(keys.map((key) => this.read(key, META_COLUMNS)));
    return rows.filter((row) => row !== null);
  }

  protected async deleteRow(key: string, iv?: string): Promise<boolean> {
    const held = iv === undefined ? [] : [JSON.stringify(iv)];
    return (await this.script(REMOVE, PREFIX + key, held)) === 1;
  }

  async removeExpired(now: string): Promise<number> {
    const keys = (await this.client.sendCommand(['SMEMBERS', INDEX])) as string[];
    const limit = JSON.stringify(now);
    const removed = await Promise.all(
      keys.map((key) => this.script(REMOVE_EXPIRED, key, [limit]) as Promise<number>),
    );
    return removed.reduce((total, one) => total + one, 0);
  }
}
