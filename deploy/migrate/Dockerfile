# リポジトリのルートをコンテキストにしてビルドする。
# ベースのイメージは、アプリ（deploy/app/Dockerfile）と同じものに揃える。
FROM node:26.13.0-bookworm-slim@sha256:bc0a2afd3b74ce12222fc8bab99271e66257f021078f5f4a5d687a77d280c1d9 AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# 実行用
# - ENTRYPOINT: node
# - USER: nonroot(65532)
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:a51c5d631b90e1b298e17a88a307b77f0b959b47de942d033acce0c96be3fb83

WORKDIR /app
COPY --from=build /app/node_modules/ ./node_modules/
# package.json は type（ES Modules）の判定に要る。
COPY package.json ./
COPY db/ ./db/

# nodeが.tsをそのまま実行できるため、ビルドしない。
CMD ["db/migrate.ts"]
