#!/bin/sh
# アプリが使用するDBユーザーとスキーマappを作る。
# - migrator: スキーマとテーブルを持ち、マイグレーション（db/migrate.ts）を実行する。
# - app: アプリが接続するユーザー。テーブルの読み書きだけができ、テーブルや関数を作ったり消したりできない。
#   アプリを乗っ取られても、データの読み書きより先へ進めないようにするため。
# 管理者（POSTGRES_USER）はDBの運用にだけ使い、アプリからは接続しない。
#
# パスワードは、POSTGRES_PASSWORDと同じく、環境変数か、<環境変数名>_FILEに指定したファイルで渡す。
# - app: DB_APP_PASSWORD（必須）
# - migrator: DB_MIGRATOR_PASSWORD（任意）。指定しないと、パスワードでは接続できないユーザーになる。
# このスクリプトは再実行されないため、パスワードを後から変えるときは管理者でALTER ROLE ... PASSWORDを実行する。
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

# パスワードはpsqlの変数で渡し、:'...'でSQLのリテラルとしてクォートさせる。
psql -v ON_ERROR_STOP=1 -v app_password="$app_password" -v migrator_password="$migrator_password" \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE ROLE migrator LOGIN;
SELECT :'migrator_password' <> '' AS has_migrator_password \gset
\if :has_migrator_password
ALTER ROLE migrator PASSWORD :'migrator_password';
\endif
CREATE ROLE app LOGIN PASSWORD :'app_password';

-- 既定ではどのユーザーもすべてのDBに接続でき、publicスキーマに一時テーブルを作れる。
REVOKE ALL ON DATABASE :"DBNAME" FROM PUBLIC;
REVOKE CONNECT ON DATABASE postgres, template1 FROM PUBLIC;
GRANT CONNECT ON DATABASE :"DBNAME" TO app;
GRANT CONNECT, CREATE ON DATABASE :"DBNAME" TO migrator;

CREATE SCHEMA app AUTHORIZATION migrator;
GRANT USAGE ON SCHEMA app TO app;
-- migratorがこれから作るテーブルとシーケンスを、appが読み書きできるようにする。
ALTER DEFAULT PRIVILEGES FOR ROLE migrator GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE migrator GRANT USAGE, SELECT ON SEQUENCES TO app;

ALTER ROLE app SET search_path = app;
ALTER ROLE migrator SET search_path = app;
SQL
