#!/bin/sh
# nginxのイメージが起動時に実行する（/docker-entrypoint.d/）。失敗すると起動しない。
# nginxがエラーにせず、意図と違う設定のまま起動してしまう値を止める。
set -eu

require_positive_integer() {
  case "$(printenv "$1" || true)" in
    "" | *[!0-9]* | 0*)
      echo "$1に1以上の整数を指定してください。" >&2
      exit 1
      ;;
  esac
}

# ないと、テンプレートの${NGINX_SERVER_NAME}が置き換わらずに残り、どのホスト名も受け付けないまま起動する。
if [ -z "${NGINX_SERVER_NAME:-}" ]; then
  echo "NGINX_SERVER_NAMEを指定してください。" >&2
  exit 1
fi

# 0だと、nginxはリクエストボディの大きさを制限しない。
require_positive_integer NGINX_MAX_BODY_BYTES
# 0だと、nginxはアプリの応答を待たず、すべてのリクエストに504を返す。
require_positive_integer NGINX_PROXY_READ_TIMEOUT_SECONDS
