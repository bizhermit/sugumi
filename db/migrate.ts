/*
 * > node db/migrate.ts
 *
 * - 接続先は環境変数`MIGRATE_DATABASE_URL`で指定する。
 * - スキーマを所有するDBユーザー（`migrator`）で接続する。
 * - アプリ（`src/`）からはせずに、専用のイメージ（`deploy/migrate/`）で実行する。
 */

import { readdir, readFile } from "node:fs/promises";
import { join, parse } from "node:path";
import { Client } from "pg";

const DATABASE_URL_ENV = "MIGRATE_DATABASE_URL";
const MIGRATIONS_DIR = "db/migrations";
const FILE_PATTERN = /^[a-z0-9_-]+\.sql$/;

type Migration = {
  readonly name: string;
  readonly nameWithoutExtension: string;
};

function loadDatabaseUrl(): string {
  const value = process.env[DATABASE_URL_ENV]?.trim();
  if (value == null || value === "") {
    console.error(
      `${DATABASE_URL_ENV}: DB接続用URLを設定してください（postgres://<ユーザー>:<パスワード>@<ホスト>:<ポート>/<DB名>）。`,
    );
    process.exit(1);
  }
  return value;
}

async function getMigrations(): Promise<Migration[]> {
  const names = (await readdir(MIGRATIONS_DIR)).toSorted();
  const result: Migration[] = [];
  for (const name of names) {
    const match = FILE_PATTERN.exec(name);
    if (match == null) continue;
    const nameWithoutExtension = parse(name).name;
    if (nameWithoutExtension.length > 120) {
      throw new Error(
        `マイグレーションファイルの名前は、拡張子を除外して120文字以内にしてください: ${nameWithoutExtension}`,
      );
    }
    result.push({ name, nameWithoutExtension });
  }
  return result;
}

const CREATE_MIGRATIONS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  name varchar(120) PRIMARY KEY
, applied_at timestamptz NOT NULL DEFAULT now()
)`;

async function migrate(db: Client, migrations: readonly Migration[]) {
  await db.query("BEGIN");
  // 同時に実行された場合も1つずつ適用するよう、トランザクションが終了するまでロックする。
  await db.query("SELECT pg_advisory_xact_lock(7316001)");
  await db.query(CREATE_MIGRATIONS_TABLE_SQL);
  // `migrator`が作成するテーブルは、既定で`app`が読み書き可能（`deploy/db/init/10-roles.sh`）。そのため、適用の記録を`app`からは変更不可にする。
  await db.query("REVOKE INSERT, UPDATE, DELETE ON schema_migrations FROM app");

  const { rows } = await db.query<{ name: string }>("SELECT name from schema_migrations");
  let updated = 0;
  /* oxlint-disable no-await-in-loop -- マイグレーションは名前の順に1つずつ実行する必要があるため。 */
  for (const migration of migrations) {
    if (rows.some((row) => row.name === migration.nameWithoutExtension)) continue;
    const sql = await readFile(join(MIGRATIONS_DIR, migration.name), "utf8");
    await db.query(sql);
    await db.query("INSERT INTO schema_migrations (name) VALUES ($1)", [migration.nameWithoutExtension]);
    console.log(`- ${migration.nameWithoutExtension}`);
    updated++;
  }
  /* oxlint-enable no-await-in-loop */
  await db.query("COMMIT");
  if (updated > 0) {
    console.log("マイグレーションを実行しました。");
  } else {
    console.log("実行するマイグレーションがありません。");
  }
}

async function main() {
  const databaseUrl = loadDatabaseUrl();
  const migrations = await getMigrations();
  const db = new Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    await migrate(db, migrations);
  } catch (err) {
    // `ROLLBACK`の失敗で元の例外を隠蔽しない。
    await db.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await db.end();
  }
}

await main();
