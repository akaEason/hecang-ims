import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';

const { types } = pg;

// COUNT/SUM 在 Postgres 里是 int8，默认会变成字符串。统一成数字，和原先 SQLite 读出来的类型一致。
types.setTypeParser(20, (val) => Number(val));

export interface RunResult {
  changes: number;
  lastInsertRowid: number;
}

export interface Statement<T> {
  get(...params: unknown[]): Promise<T | undefined>;
  all(...params: unknown[]): Promise<T[]>;
  run(...params: unknown[]): Promise<RunResult>;
}

export interface Db {
  prepare<T = any>(sql: string): Statement<T>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: () => Promise<T>): Promise<T>;
}

type Queryable = {
  query(text: string, values?: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }>;
};

/** 把仍按位置书写的 ? 换成 Postgres 的 $1、$2。发给数据库的语句不再使用 SQLite 占位符。 */
export function toPg(sql: string): string {
  let n = 0;
  return sql.replace(/\?/g, () => {
    n += 1;
    return `$${n}`;
  });
}

function splitSql(sql: string): string[] {
  return sql
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function createDb(pool: pg.Pool): Db {
  const store = new AsyncLocalStorage<pg.PoolClient>();

  function active(): Queryable {
    return store.getStore() ?? pool;
  }

  function prepare<T = any>(sql: string): Statement<T> {
    const text = toPg(sql);
    return {
      async get(...params: unknown[]) {
        const result = await active().query(text, params);
        return result.rows[0] as T | undefined;
      },
      async all(...params: unknown[]) {
        const result = await active().query(text, params);
        return result.rows as T[];
      },
      async run(...params: unknown[]) {
        const result = await active().query(text, params);
        const row = result.rows[0] as { id?: unknown } | undefined;
        const id = row && row.id != null ? Number(row.id) : 0;
        return { changes: result.rowCount ?? 0, lastInsertRowid: id };
      },
    };
  }

  async function exec(sql: string): Promise<void> {
    const runner = active();
    for (const part of splitSql(sql)) {
      await runner.query(part);
    }
  }

  async function transaction<T>(fn: () => Promise<T>): Promise<T> {
    if (store.getStore()) return fn();
    const client = await pool.connect();
    try {
      return await store.run(client, async () => {
        await client.query('BEGIN');
        try {
          const result = await fn();
          await client.query('COMMIT');
          return result;
        } catch (err) {
          try {
            await client.query('ROLLBACK');
          } catch {
            // 连接已断开时，回滚失败不影响把原错误抛出去。
          }
          throw err;
        }
      });
    } finally {
      client.release();
    }
  }

  return { prepare, exec, transaction };
}
