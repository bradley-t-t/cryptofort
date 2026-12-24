import { TABLE } from '../../constants/stores/SchemaConstants.js';
import {
  COLUMNS,
  META_COLUMNS,
  SEALED_COLUMNS,
  type TextRow,
} from '../../utils/stores/TextRowUtility.js';
import { KeyedStore } from './KeyedStoreService.js';

export interface SQLResult {
  rows: TextRow[];
  /** How many rows an update or delete changed. */
  count: number;
}

/** The statements MySQL, SQL Server and Oracle share. A subclass runs them and names what differs. */
export abstract class SQLTable extends KeyedStore {
  /** Creates the table, and accepts that another process may have just created it. */
  protected abstract readonly tableDDL: string;
  /** The placeholder for the value at this position, counted from 0. */
  protected abstract mark(position: number): string;
  protected abstract execute(sql: string, values?: (string | null)[]): Promise<SQLResult>;
  /** The IV column in a form this database can compare with text. */
  protected readonly comparableIv: string = 'secret_iv';

  // The table is looked for first, so an account that may not create tables can use one made for it.
  // Any other problem, such as a refused login, fails again on the create and is reported from there.
  async init(): Promise<void> {
    try {
      await this.execute(`select record_key from ${TABLE} where 1 = 0`);
    } catch {
      await this.execute(this.tableDDL);
    }
  }

  protected async insertRow(key: string, row: TextRow): Promise<void> {
    const marks = ['record_key', ...COLUMNS].map((_, i) => this.mark(i));
    await this.execute(
      `insert into ${TABLE} (record_key, ${COLUMNS.join(', ')}) values (${marks.join(', ')})`,
      [key, ...COLUMNS.map((column) => row[column])],
    );
  }

  protected async updateRow(key: string, patch: TextRow): Promise<void> {
    const sets = Object.keys(patch).map((column, i) => `${column} = ${this.mark(i)}`);
    await this.execute(
      `update ${TABLE} set ${sets.join(', ')} where record_key = ${this.mark(sets.length)}`,
      [...Object.values(patch), key],
    );
  }

  protected async readRow(key: string): Promise<TextRow | null> {
    const { rows } = await this.execute(
      `select ${COLUMNS.join(', ')} from ${TABLE} where record_key = ${this.mark(0)}`,
      [key],
    );
    return rows[0] ?? null;
  }

  protected async readMetaRows(): Promise<TextRow[]> {
    return (await this.execute(`select ${META_COLUMNS.join(', ')} from ${TABLE}`)).rows;
  }

  protected async deleteRow(key: string, iv?: string): Promise<boolean> {
    const byKey = `delete from ${TABLE} where record_key = ${this.mark(0)}`;
    const { count } =
      iv === undefined
        ? await this.execute(byKey, [key])
        : await this.execute(`${byKey} and ${this.comparableIv} = ${this.mark(1)}`, [key, iv]);
    return count > 0;
  }

  async removeExpired(now: string): Promise<number> {
    const { count } = await this.execute(
      `delete from ${TABLE} where expires_at <= ${this.mark(0)}`,
      [now],
    );
    return count;
  }
}

/** The table's columns. The key and the expiry are short because they are looked up; the rest can
 * be any length. */
export function tableColumns(types: { short: string; long: string }): string {
  const rest = [...META_COLUMNS, ...SEALED_COLUMNS]
    .filter((column) => column !== 'expires_at')
    .map((column) => `${column} ${types.long}`);
  return [
    `record_key ${types.short} not null primary key`,
    `expires_at ${types.short}`,
    ...rest,
  ].join(', ');
}
