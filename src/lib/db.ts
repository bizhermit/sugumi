import { Pool, types, type PoolClient } from "pg";
import type { Logger } from "./logger.ts";

types.setTypeParser(types.builtins.DATE, (value) => Temporal.PlainDate.from(value));
types.setTypeParser(types.builtins.TIME, (value) => Temporal.PlainTime.from(value));

export type DataBase = Pool;

const CONNECTION_TIMEOUT_MS = 5_000;
const STATEMENT_TIMEOUT_MS = 30_000;

/**
 * DBの接続プールを生成する。この時点では接続しないため、接続可能かは最初のクエリまで判明しない。
 * 使用後は`end()`で切断する。
 */
export function createDb(databaseUrl: string, logger: Logger): DataBase {
  const db = new Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    statement_timeout: STATEMENT_TIMEOUT_MS,
  });
  db.on("error", (err) => {
    logger.error("DB接続が切断されました。", { err });
  });
  return db;
}

/**
 * `fn`をトランザクションの中で実行する。`fn`が例外をスローした場合は、`ROLLBACK`して同じ例外をスローする。
 *
 * @param fn トランザクションの中で実行する処理。
 *   クエリは`db`ではなく、指定された`client`で実行する。
 *   `db`で実行したクエリは、トランザクションに含まれない。
 * @returns `fn`の戻り値。
 */
export async function transaction<T>(db: DataBase, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    client.release();
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
      client.release();
    } catch {
      // `ROLLBACK`不可の接続は再利用不可であるため、プールに返却せず破棄する。`ROLLBACK`の失敗ではなく、元の例外をスローする。
      client.release(true);
    }
    throw err;
  }
}
