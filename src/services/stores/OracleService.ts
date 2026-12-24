import { TABLE } from '../../constants/stores/SchemaConstants.js';
import type { TextRow } from '../../utils/stores/TextRowUtility.js';
import { type SQLResult, SQLTable, tableColumns } from './SQLTableService.js';

interface OracleConnection {
  execute(
    sql: string,
    values: (string | null)[],
    options: object,
  ): Promise<{ rows?: unknown[]; metaData?: { name: string }[]; rowsAffected?: number }>;
  close(): Promise<void>;
}

/** The part of an `oracledb` pool used here. */
export interface OracleClient {
  getConnection(): Promise<OracleConnection>;
}

export class OracleAdapter extends SQLTable {
  // Error 955 says the name is already used by an existing table.
  protected readonly tableDDL = `begin execute immediate 'create table ${TABLE} (${tableColumns({
    short: 'varchar2(64)',
    long: 'clob',
  })})'; exception when others then if sqlcode != -955 then raise; end if; end;`;

  // Oracle refuses to compare a clob with text.
  protected override readonly comparableIv = 'to_char(secret_iv)';

  constructor(private readonly client: OracleClient) {
    super();
  }

  protected mark(position: number): string {
    return `:${position + 1}`;
  }

  protected async execute(sql: string, values: (string | null)[] = []): Promise<SQLResult> {
    const { default: oracledb } = await import('oracledb');
    const connection = await this.client.getConnection();
    try {
      const result = await connection.execute(sql, values, {
        autoCommit: true,
        outFormat: oracledb.OUT_FORMAT_ARRAY,
        // Long text comes back as a stream unless it is asked for as a string.
        fetchTypeHandler: (column: { dbType: unknown }) =>
          column.dbType === oracledb.DB_TYPE_CLOB ? { type: oracledb.STRING } : undefined,
      });
      const names = (result.metaData ?? []).map((column) => column.name.toLowerCase());
      const rows = ((result.rows ?? []) as (string | null)[][]).map((row): TextRow =>
        Object.fromEntries(names.map((name, i) => [name, row[i]])),
      );
      return { rows, count: result.rowsAffected ?? 0 };
    } finally {
      await connection.close();
    }
  }
}
