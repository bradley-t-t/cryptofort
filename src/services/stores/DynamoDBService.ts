import { TABLE } from '../../constants/stores/SchemaConstants.js';
import { META_COLUMNS, type TextRow } from '../../utils/stores/TextRowUtility.js';
import { KeyedStore } from './KeyedStoreService.js';

type Item = Record<string, { S?: string }>;
type Reply<T> = Promise<T>;

/** The part of the `DynamoDB` class in `@aws-sdk/client-dynamodb` used here. */
export interface DynamoDBClient {
  describeTable(input: { TableName: string }): Reply<{ Table?: { TableStatus?: string } }>;
  createTable(input: never): Reply<unknown>;
  putItem(input: never): Reply<unknown>;
  updateItem(input: never): Reply<unknown>;
  getItem(input: never): Reply<{ Item?: unknown }>;
  scan(input: never): Reply<{ Items?: unknown; LastEvaluatedKey?: unknown }>;
  deleteItem(input: never): Reply<unknown>;
}

const isError = (err: unknown, name: string): boolean => (err as Error).name === name;

// Values are kept as JSON text. That gives null a form, and one that sorts after every timestamp,
// so comparing expiries never matches a credential without one.
function toItem(row: TextRow): Item {
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, { S: JSON.stringify(v) }]));
}

function fromItem(item: Item): TextRow {
  return Object.fromEntries(
    Object.entries(item)
      .filter(([column]) => column !== 'record_key')
      .map(([column, value]) => [column, JSON.parse(value.S ?? 'null') as string | null]),
  );
}

export class DynamoDBAdapter extends KeyedStore {
  constructor(private readonly client: DynamoDBClient) {
    super();
  }

  private key(key: string): { TableName: string; Key: Item } {
    return { TableName: TABLE, Key: { record_key: { S: key } } };
  }

  async init(): Promise<void> {
    try {
      const { Table } = await this.client.describeTable({ TableName: TABLE });
      if (Table?.TableStatus !== 'CREATING') return;
    } catch (err) {
      if (!isError(err, 'ResourceNotFoundException')) throw err;
      try {
        await this.client.createTable({
          TableName: TABLE,
          BillingMode: 'PAY_PER_REQUEST',
          AttributeDefinitions: [{ AttributeName: 'record_key', AttributeType: 'S' }],
          KeySchema: [{ AttributeName: 'record_key', KeyType: 'HASH' }],
        } as never);
      } catch (createErr) {
        // Another process is creating it.
        if (!isError(createErr, 'ResourceInUseException')) throw createErr;
      }
    }
    // A new table refuses reads and writes until DynamoDB has finished making it.
    const { waitUntilTableExists } = await import('@aws-sdk/client-dynamodb');
    await waitUntilTableExists(
      { client: this.client as never, maxWaitTime: 120 },
      { TableName: TABLE },
    );
  }

  /** Runs a write that carries a condition, and tells whether the condition held. */
  private async whenTrue(write: Promise<unknown>): Promise<boolean> {
    try {
      await write;
      return true;
    } catch (err) {
      if (isError(err, 'ConditionalCheckFailedException')) return false;
      throw err;
    }
  }

  protected async insertRow(key: string, row: TextRow): Promise<void> {
    const inserted = await this.whenTrue(
      this.client.putItem({
        TableName: TABLE,
        Item: { ...toItem(row), record_key: { S: key } },
        ConditionExpression: 'attribute_not_exists(record_key)',
      } as never),
    );
    if (!inserted) throw new Error('cryptofort: this credential already exists');
  }

  protected async updateRow(key: string, patch: TextRow): Promise<void> {
    const columns = Object.keys(patch);
    const values = toItem(patch);
    await this.whenTrue(
      this.client.updateItem({
        ...this.key(key),
        UpdateExpression: `set ${columns.map((_, i) => `#c${i} = :v${i}`).join(', ')}`,
        ConditionExpression: 'attribute_exists(record_key)',
        ExpressionAttributeNames: Object.fromEntries(columns.map((c, i) => [`#c${i}`, c])),
        ExpressionAttributeValues: Object.fromEntries(columns.map((c, i) => [`:v${i}`, values[c]])),
      } as never),
    );
  }

  protected async readRow(key: string): Promise<TextRow | null> {
    const { Item } = await this.client.getItem({ ...this.key(key), ConsistentRead: true } as never);
    return Item ? fromItem(Item as Item) : null;
  }

  private async scan(columns: readonly string[]): Promise<Item[]> {
    const items: Item[] = [];
    let start: unknown;
    do {
      const page = await this.client.scan({
        TableName: TABLE,
        ConsistentRead: true,
        ExclusiveStartKey: start,
        ProjectionExpression: columns.map((_, i) => `#c${i}`).join(', '),
        ExpressionAttributeNames: Object.fromEntries(columns.map((c, i) => [`#c${i}`, c])),
      } as never);
      items.push(...((page.Items ?? []) as Item[]));
      start = page.LastEvaluatedKey;
    } while (start);
    return items;
  }

  protected async readMetaRows(): Promise<TextRow[]> {
    return (await this.scan(META_COLUMNS)).map(fromItem);
  }

  protected async deleteRow(key: string, iv?: string): Promise<boolean> {
    const unchanged = iv !== undefined && {
      ConditionExpression: 'secret_iv = :iv',
      ExpressionAttributeValues: toItem({ ':iv': iv }),
    };
    return this.whenTrue(this.client.deleteItem({ ...this.key(key), ...unchanged } as never));
  }

  async removeExpired(now: string): Promise<number> {
    const limit = JSON.stringify(now);
    let removed = 0;
    for (const item of await this.scan(['record_key', 'expires_at'])) {
      if ((item.expires_at?.S ?? 'null') > limit) continue;
      const deleted = await this.whenTrue(
        this.client.deleteItem({
          ...this.key(item.record_key.S ?? ''),
          ConditionExpression: 'expires_at <= :now',
          ExpressionAttributeValues: { ':now': { S: limit } },
        } as never),
      );
      if (deleted) removed++;
    }
    return removed;
  }
}
