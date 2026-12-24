import { TABLE } from '../../constants/stores/SchemaConstants.js';
import type { TextRow } from '../../utils/stores/TextRowUtility.js';
import { type SQLResult, SQLTable, tableColumns } from './SQLTableService.js';

interface SQLServerRequest {
  input(name: string, value: string | null): unknown;
  query(sql: string): Promise<{ recordset?: unknown; rowsAffected: number[] }>;
}

/** The part of an `mssql` connection pool used here. */
export interface SQLServerClient {
  request(): SQLServerRequest;
}

export class SQLServerAdapter extends SQLTable {
  // Error 2714 says the table already exists.
  protected readonly tableDDL = `begin try create table ${TABLE} (${tableColumns({
    short: 'nvarchar(64)',
    long: 'nvarchar(max)',
  })}) end try begin catch if error_number() <> 2714 throw; end catch`;

  constructor(private readonly client: SQLServerClient) {
    super();
  }

  protected mark(position: number): string {
    return `@p${position}`;
  }

  protected async execute(sql: string, values: (string | null)[] = []): Promise<SQLResult> {
    const request = this.client.request();
    values.forEach((value, i) => request.input(`p${i}`, value));
    const { recordset, rowsAffected } = await request.query(sql);
    return { rows: (recordset ?? []) as TextRow[], count: rowsAffected[0] ?? 0 };
  }
}
