#!/usr/bin/env bash
# 試作ディレクトリ（proto/<テーマ>）を扱う。
#   proto.sh start <テーマ>    現在のリポジトリ一式をコピーして、試作ディレクトリを作る。
#   proto.sh changes <テーマ>  コピーした時点から追加・変更・削除したファイルを一覧する。
set -euo pipefail

action="${1:-}"
theme="${2:-}"
if [[ ! "$action" =~ ^(start|changes)$ || ! "$theme" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]; then
  echo "使い方: proto.sh <start|changes> <テーマ（英小文字・数字・ハイフン）>" >&2
  exit 1
fi

root="$(cd "$(dirname "$0")/../../.." && pwd)"
dir="$root/proto/$theme"
# コピーした時点のファイルとハッシュの一覧。
# 本体は試作の間も書き換わるため、変更の有無は本体ではなくこの一覧と比べて判定する。
base="$dir/.proto-base"

# 試作ディレクトリ内のファイルとハッシュを出力する。
# node_modulesとdistは、インストールやビルドのたびに変わるため含めない。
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
    echo "すでに存在します: $dir" >&2
    exit 1
  fi
  mkdir -p "$dir"
  # .git・local・proto: 試作に使わない。protoはコピー先自身も含む。
  # dist: ビルドで作り直す。
  # .claude・CLAUDE.local.md: コピーすると、試作ディレクトリの分もClaudeの設定・スキル・指示として読み込まれる。
  # node_modulesはコピーする。リンクにすると、試作でのパッケージの追加が本体のnode_modulesを書き換える。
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
# sha256sumの出力は「ハッシュ（64文字）、空白2つ、./で始まるパス」。
manifest | awk '
  { hash = substr($0, 1, 64); path = substr($0, 69) }
  NR == FNR { base[path] = hash; next }
  { seen[path] = 1 }
  !(path in base) { print "追加", path; next }
  base[path] != hash { print "変更", path }
  END { for (path in base) if (!(path in seen)) print "削除", path }
' "$base" - | sort -k2
