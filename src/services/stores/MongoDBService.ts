import { TABLE } from '../../constants/stores/SchemaConstants.js';
import { META_COLUMNS, type TextRow } from '../../utils/stores/TextRowUtility.js';
import { KeyedStore } from './KeyedStoreService.js';

interface MongoDBCollection {
  insertOne(doc: object): Promise<unknown>;
  updateOne(filter: object, update: object): Promise<unknown>;
  findOne(filter: object): Promise<unknown>;
  find(filter: object, options: object): { toArray(): Promise<unknown[]> };
  deleteOne(filter: object): Promise<unknown>;
  deleteMany(filter: object): Promise<{ deletedCount: number }>;
}

/** The part of a `mongodb` database handle used here. */
export interface MongoDBClient {
  collection(name: string): unknown;
}

export class MongoDBAdapter extends KeyedStore {
  private readonly records: MongoDBCollection;

  constructor(db: MongoDBClient) {
    super();
    this.records = db.collection(TABLE) as MongoDBCollection;
  }

  // MongoDB makes a collection on its first insert. Reading once reports a bad connection now.
  async init(): Promise<void> {
    await this.records.findOne({ _id: '' });
  }

  protected async insertRow(key: string, row: TextRow): Promise<void> {
    await this.records.insertOne({ _id: key, ...row });
  }

  protected async updateRow(key: string, patch: TextRow): Promise<void> {
    await this.records.updateOne({ _id: key }, { $set: patch });
  }

  protected async readRow(key: string): Promise<TextRow | null> {
    return (await this.records.findOne({ _id: key })) as TextRow | null;
  }

  protected async readMetaRows(): Promise<TextRow[]> {
    const projection = Object.fromEntries(META_COLUMNS.map((column) => [column, 1]));
    return (await this.records.find({}, { projection }).toArray()) as TextRow[];
  }

  protected async deleteRow(key: string): Promise<void> {
    await this.records.deleteOne({ _id: key });
  }

  // A null expiry is never matched: $lte only compares values of the same type.
  async removeExpired(now: string): Promise<number> {
    return (await this.records.deleteMany({ expires_at: { $lte: now } })).deletedCount;
  }
}
