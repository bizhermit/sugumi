# 更新する場合はダイジェストを取得して置換する。
# > docker buildx imagetools inspect node:<バージョン>-bookworm-slim
# > docker buildx imagetools inspect gcr.io/distroless/nodejs26-debian13:nonroot
FROM node:26.13.0-bookworm-slim@sha256:bc0a2afd3b74ce12222fc8bab99271e66257f021078f5f4a5d687a77d280c1d9 AS build

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src/ ./src/
COPY locales/ ./locales/
COPY scripts/build-assets.ts scripts/i18n-files.ts ./scripts/
# `dependencies`が空の場合は、`node_modules/`が作成されないため後の`COPY`が失敗する。そのため、`node_modules/`を事前に作成する。
RUN npx tsc -p tsconfig.build.json \
    && node scripts/build-assets.ts \
    && npm prune --omit=dev \
    && mkdir -p node_modules

# ベースイメージが`USER`を`nonroot`に設定しているため`USER`は指定しない。
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:a51c5d631b90e1b298e17a88a307b77f0b959b47de942d033acce0c96be3fb83

ENV NODE_ENV=production

WORKDIR /app
COPY --from=build /app/node_modules/ ./node_modules/
# `package.json`は`imports`（`#jsx`）の解決に必要。
COPY package.json ./
COPY --from=build /app/dist/src/ ./dist/src/
COPY --from=build /app/dist/public/ ./dist/public/
COPY --from=build /app/dist/assets.json ./dist/
COPY static/ ./static/

EXPOSE 3000

# ベースイメージの`ENTRYPOINT`が`node`であるため、スクリプトのパスのみを指定する。
CMD ["dist/src/main.js"]
