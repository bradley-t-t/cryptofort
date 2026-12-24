import { TABLE } from '../../constants/stores/SchemaConstants.js';
import { SEALED_COLUMNS, type TextRow } from '../../utils/stores/TextRowUtility.js';
import { KeyedStore } from './KeyedStoreService.js';

/** The part of an `@elastic/elasticsearch` client used here. */
export interface ElasticsearchClient {
  transport: {
    request(params: {
      method: string;
      path: string;
      querystring?: Record<string, string | number>;
      body?: object;
    }): Promise<unknown>;
  };
}

interface Hit {
  _source: TextRow;
  sort: string[];
}

const PAGE = 1000;
// Elasticsearch refuses a write that raced another on the same record. Trying again always works in
// the end, because each refusal means the other write went through.
const RETRIES = 50;
const REMOVE_UNCHANGED =
  "if (ctx._source.secret_iv == params.iv) { ctx.op = 'delete' } else { ctx.op = 'noop' }";

function statusOf(err: unknown): number | undefined {
  return (err as { statusCode?: number }).statusCode;
}

export class ElasticsearchAdapter extends KeyedStore {
  constructor(private readonly client: ElasticsearchClient) {
    super();
  }

  // Every write is made visible to search before it returns, so a credential just stored is found.
  private async send(
    method: string,
    path: string,
    body?: object,
    querystring?: Record<string, string | number>,
  ): Promise<unknown> {
    return this.client.transport.request({ method, path: `/${TABLE}${path}`, body, querystring });
  }

  /** Runs a request on one record and gives null when the record is not there. */
  private async unlessMissing(request: Promise<unknown>): Promise<unknown> {
    try {
      return await request;
    } catch (err) {
      if (statusOf(err) === 404) return null;
      throw err;
    }
  }

  // Only the two columns that are searched on are indexed. The rest is stored and given back.
  async init(): Promise<void> {
    if ((await this.unlessMissing(this.send('GET', '/_mapping'))) !== null) return;
    const properties = { record_key: { type: 'keyword' }, expires_at: { type: 'date' } };
    try {
      await this.send('PUT', '', { mappings: { dynamic: false, properties } });
    } catch (err) {
      const type = (err as { body?: { error?: { type?: string } } }).body?.error?.type;
      if (type !== 'resource_already_exists_exception') throw err;
    }
  }

  protected async insertRow(key: string, row: TextRow): Promise<void> {
    await this.send('PUT', `/_create/${key}`, { record_key: key, ...row }, { refresh: 'true' });
  }

  protected async updateRow(key: string, patch: TextRow): Promise<void> {
    const options = { refresh: 'true', retry_on_conflict: RETRIES };
    await this.unlessMissing(this.send('POST', `/_update/${key}`, { doc: patch }, options));
  }

  protected async readRow(key: string): Promise<TextRow | null> {
    const found = await this.unlessMissing(this.send('GET', `/_doc/${key}`));
    return (found as Hit | null)?._source ?? null;
  }

  protected async readMetaRows(): Promise<TextRow[]> {
    const rows: TextRow[] = [];
    let after: string[] | undefined;
    for (;;) {
      const page = (await this.send('POST', '/_search', {
        size: PAGE,
        sort: [{ record_key: 'asc' }],
        _source: { excludes: SEALED_COLUMNS },
        ...(after ? { search_after: after } : {}),
      })) as { hits: { hits: Hit[] } };
      const { hits } = page.hits;
      rows.push(...hits.map((hit) => hit._source));
      if (hits.length < PAGE) return rows;
      after = hits[hits.length - 1].sort;
    }
  }

  protected async deleteRow(key: string, iv?: string): Promise<boolean> {
    const refresh = { refresh: 'true' };
    const request =
      iv === undefined
        ? this.send('DELETE', `/_doc/${key}`, undefined, refresh)
        : this.send(
            'POST',
            `/_update/${key}`,
            { script: { source: REMOVE_UNCHANGED, params: { iv } } },
            { ...refresh, retry_on_conflict: RETRIES },
          );
    const reply = (await this.unlessMissing(request)) as { result: string } | null;
    return reply?.result === 'deleted';
  }

  // A record changed while this runs is skipped, not deleted; the next sweep looks at it again.
  async removeExpired(now: string): Promise<number> {
    const query = { range: { expires_at: { lte: now } } };
    const options = { refresh: 'true', conflicts: 'proceed' };
    const result = await this.send('POST', '/_delete_by_query', { query }, options);
    return (result as { deleted: number }).deleted;
  }
}
