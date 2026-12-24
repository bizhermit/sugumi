# リポジトリのルートをコンテキストにしてビルドする。
# ベースイメージは、アプリ（`deploy/app/Dockerfile`）と同じものに統一する。
FROM node:26.13.0-bookworm-slim@sha256:bc0a2afd3b74ce12222fc8bab99271e66257f021078f5f4a5d687a77d280c1d9 AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# ベースイメージが`USER`を`nonroot`に設定しているため`USER`は指定しない。
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:a51c5d631b90e1b298e17a88a307b77f0b959b47de942d033acce0c96be3fb83

WORKDIR /app
COPY --from=build /app/node_modules/ ./node_modules/
# `package.json`がない場合も動作する。`type`の指定がある場合は`node`が中身から形式を判定せずに、ES Modulesとして読み込む。
COPY package.json ./
COPY db/ ./db/

# ベースイメージの`ENTRYPOINT`が`node`であるため、スクリプトのパスのみを指定する。
# `node`が`.ts`をそのまま実行可能なためビルドしない。
CMD ["db/migrate.ts"]
