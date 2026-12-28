/*
 * テスト用DBは環境変数`APP_TEST_DATABASE_URL`（`app`ロール）と`MIGRATE_TEST_DATABASE_URL`（`migrator`ロール）で指定する。
 * テストファイルは並列に実行されるため、各ファイルは固有の接頭辞で始まるユーザー名のみを作成・削除する。
 */

import { execFileSync } from "node:child_process";
import { createDb, type DataBase } from "../../../src/lib/db.ts";
import { createTestLogger } from "./logger.ts";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (value == null || value === "") {
    throw new Error(`${name}を設定してください。DBを使用するテストに必要です。`);
  }
  return value;
}

/**
 * テスト用DBにマイグレーションを実行して、`app`ロールで接続するプールを返却する。使用後は`end()`で切断する。
 * 環境変数が設定されていない場合は、例外をスローする。
 */
export function prepareTestDb(): DataBase {
  const url = requireEnv("APP_TEST_DATABASE_URL");
  const migrationUrl = requireEnv("MIGRATE_TEST_DATABASE_URL");
  execFileSync("node", ["db/migrate.ts"], {
    env: { ...process.env, MIGRATE_DATABASE_URL: migrationUrl },
    stdio: ["ignore", "ignore", "inherit"],
  });
  return createDb(url, createTestLogger());
}

/**
 * ユーザー名が`prefix`で始まるアカウントをそのセッションと端末の記録ごと削除する。
 */
export async function deleteAccounts(db: DataBase, prefix: string): Promise<void> {
  await db.query("DELETE FROM accounts WHERE username LIKE $1", [`${prefix}%`]);
}

/**
 * 接続元の試行の記録を削除して、失敗回数と遮断をリセットする。
 */
export async function deleteAddressFailures(db: DataBase, address: string): Promise<void> {
  await db.query("DELETE FROM login_throttles WHERE address = $1", [address]);
}
