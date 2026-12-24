#!/bin/sh
# nginxのイメージが起動時に実行する（`/docker-entrypoint.d/`）。失敗した場合は起動しない。
# nginxがエラーにせず意図と異なる設定のまま起動する値を拒否する。
set -eu

require_positive_integer() {
  case "$(printenv "$1" || true)" in
    "" | *[!0-9]* | 0*)
      echo "$1に1以上の整数を指定してください。" >&2
      exit 1
      ;;
  esac
}

# ない場合はテンプレートの`${NGINX_SERVER_NAME}`が置換されず、どのホスト名も許可しないまま起動する。
if [ -z "${NGINX_SERVER_NAME:-}" ]; then
  echo "NGINX_SERVER_NAMEを指定してください。" >&2
  exit 1
fi

# 0の場合はnginxがリクエストボディの大きさを制限しない。
require_positive_integer NGINX_MAX_BODY_BYTES
# 0の場合はnginxがアプリの応答を待機せずに、全てのリクエストに504で応答する。
require_positive_integer NGINX_PROXY_READ_TIMEOUT_SECONDS
