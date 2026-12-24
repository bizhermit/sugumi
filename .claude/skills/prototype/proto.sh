#!/usr/bin/env bash
# 試作ディレクトリ（`proto/<テーマ>`）を操作する。
#   proto.sh start <テーマ>    現在のリポジトリ一式をコピーして、試作ディレクトリを作成する。
#   proto.sh changes <テーマ>  コピーした時点から追加・変更・削除したファイルを一覧する。
set -euo pipefail

action="${1:-}"
theme="${2:-}"
if [[ ! "$action" =~ ^(start|changes)$ || ! "$theme" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]; then
  echo "使用方法: proto.sh <start|changes> <テーマ（英小文字・数字・ハイフン）>" >&2
  exit 1
fi

root="$(cd "$(dirname "$0")/../../.." && pwd)"
dir="$root/proto/$theme"
# コピーした時点のファイルとハッシュの一覧。
# 本体は試作の間も変更されるため、変更の有無は本体ではなくこの一覧と比較して判定する。
base="$dir/.proto-base"

# 試作ディレクトリ内のファイルとハッシュを出力する。
# `node_modules`と`dist`は、インストールやビルドの度に変更されるため除外する。
manifest() {
  (
    cd "$dir"
    find . -type f -not -path "./node_modules/*" -not -path "./dist/*" -not -path "./.proto-base" -print0 |
      sort -z |
      xargs -0 sha256sum
  )
}

if [ "$action" = start ]; then
  if [ -e "$dir" ]; then
    echo "既に存在します: $dir" >&2
    exit 1
  fi
  mkdir -p "$dir"
  # `.git`・`local`・`proto`: 試作に使用しない。`proto`はコピー先自身も含む。
  # `dist`: ビルドで再作成する。
  # `.claude`・`CLAUDE.local.md`: コピーした場合は試作ディレクトリの分も、Claudeの設定・スキル・指示として読み込まれる。
  # `node_modules`: リンクにした場合は試作でパッケージを追加したときに、本体の分も変更されるためコピーする。
  tar -C "$root" --anchored \
    --exclude=./.git --exclude=./local --exclude=./proto --exclude=./dist \
    --exclude=./.claude --exclude=./CLAUDE.local.md \
    -cf - . | tar -C "$dir" -xf -
  manifest >"$base"
  echo "作成しました: $dir"
  exit 0
fi

if [ ! -f "$base" ]; then
  echo "試作ディレクトリがありません: $dir" >&2
  exit 1
fi
# `sha256sum`の出力は「ハッシュ（64文字）、空白2つ、`./`で始まるパス」の形式。
manifest | awk '
  { hash = substr($0, 1, 64); path = substr($0, 69) }
  NR == FNR { base[path] = hash; next }
  { seen[path] = 1 }
  !(path in base) { print "追加", path; next }
  base[path] != hash { print "変更", path }
  END { for (path in base) if (!(path in seen)) print "削除", path }
' "$base" - | sort -k2
