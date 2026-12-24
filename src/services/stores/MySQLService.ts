import { TABLE } from '../../constants/stores/SchemaConstants.js';
import type { TextRow } from '../../utils/stores/TextRowUtility.js';
import { type SQLResult, SQLTable, tableColumns } from './SQLTableService.js';

/** The part of a `mysql2/promise` pool or connection used here. */
export interface MySQLClient {
  execute(sql: string, values?: (string | null)[]): Promise<[unknown, unknown]>;
}

/** MySQL and MariaDB. */
export class MySQLAdapter extends SQLTable {
  protected readonly tableDDL = `create table if not exists ${TABLE} (${tableColumns({
    short: 'varchar(64)',
    long: 'longtext',
  })}) character set utf8mb4`;

  constructor(private readonly client: MySQLClient) {
    super();
  }

  protected mark(): string {
    return '?';
  }

  protected async execute(sql: string, values: (string | null)[] = []): Promise<SQLResult> {
    const [result] = await this.client.execute(sql, values);
    return Array.isArray(result)
      ? { rows: result as TextRow[], count: 0 }
      : { rows: [], count: (result as { affectedRows: number }).affectedRows };
  }
}
