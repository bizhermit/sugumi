#!/bin/sh
# アプリが使用するDBユーザーとスキーマ`app`を作成する。
# - `migrator`: スキーマとテーブルを所有する。マイグレーション（`db/migrate.ts`）を実行する。
# - `app`: アプリが接続する。データの読み書きのみ可能。
#   → アプリを乗っ取られた場合も、データの読み書き以外を実行不可にするため。
# 管理者（`POSTGRES_USER`）はDBの運用にのみ使用する。アプリからは接続しない。
#
# パスワードは`POSTGRES_PASSWORD`と同様に環境変数か、`<環境変数名>_FILE`に指定したファイルで設定する。
# - `app`: `DB_APP_PASSWORD`（必須）
# - `migrator`: `DB_MIGRATOR_PASSWORD`（任意）。指定しない場合はパスワードでは接続不可のユーザーとして作成する。
# このスクリプトは再実行されないためパスワードを後から変更する場合は、管理者で`ALTER ROLE ... PASSWORD`を実行する。
set -eu

read_password() {
  file=$(printenv "$1_FILE" || true)
  if [ -n "$file" ]; then
    cat "$file"
  else
    printenv "$1" || true
  fi
}

app_password=$(read_password DB_APP_PASSWORD)
migrator_password=$(read_password DB_MIGRATOR_PASSWORD)
if [ -z "$app_password" ]; then
  echo "DB_APP_PASSWORDかDB_APP_PASSWORD_FILEを指定してください。" >&2
  exit 1
fi

# パスワードに「'」等が含まれている場合も、SQLの構文として解釈されないよう`psql`の変数（`-v`）で指定する。
# SQLの中で「:'変数名'」と記述した場合は、`psql`が値を文字列リテラルとしてクォートして挿入する。
psql -v ON_ERROR_STOP=1 -v app_password="$app_password" -v migrator_password="$migrator_password" \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE ROLE migrator LOGIN;
SELECT :'migrator_password' <> '' AS has_migrator_password \gset
\if :has_migrator_password
ALTER ROLE migrator PASSWORD :'migrator_password';
\endif
CREATE ROLE app LOGIN PASSWORD :'app_password';

-- 既定ではどのユーザーも全てのDBに接続可能で、接続したDBに一時テーブルを作成可能。
REVOKE ALL ON DATABASE :"DBNAME" FROM PUBLIC;
REVOKE CONNECT ON DATABASE postgres, template1 FROM PUBLIC;
GRANT CONNECT ON DATABASE :"DBNAME" TO app;
GRANT CONNECT, CREATE ON DATABASE :"DBNAME" TO migrator;

CREATE SCHEMA app AUTHORIZATION migrator;
GRANT USAGE ON SCHEMA app TO app;
-- `migrator`がこれから作成するテーブルとシーケンスを`app`が読み書き可能にする。
ALTER DEFAULT PRIVILEGES FOR ROLE migrator GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE migrator GRANT USAGE, SELECT ON SEQUENCES TO app;

ALTER ROLE app SET search_path = app;
ALTER ROLE migrator SET search_path = app;
SQL
