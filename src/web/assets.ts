import { readFileSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ASSETS_PREFIX, assetUrl } from "./_shared/asset-url.ts";

export type Assets = {
  readonly styles?: readonly string[];
  readonly scripts?: readonly string[];
};

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

/**
 * `scripts/build-assets.ts`が`dist/assets.json`に出力する。
 */
export type AssetManifest = {
  /**
   * - キー: `dist/public/`からの相対パス
   * - 値: そのファイルのバージョン
   */
  readonly files: Readonly<Record<string, string>>;
  readonly i18nVersion: string;
};

type Asset = {
  readonly body: Buffer;
  readonly contentType: string;
  readonly version: string;
};

export type AssetCache = {
  /**
   * キャッシュさせる秒数を指定する。0以下を指定した場合は、毎回サーバーに確認させる（`no-cache`）。
   */
  readonly maxAge: number;
  readonly immutable?: boolean;
};

export type AssetOptions = {
  readonly cache?: AssetCache;
};

const DEFAULT_CACHE = {
  maxAge: 60 * 60 * 24 * 90,
  immutable: true,
} as const satisfies AssetCache;

const PUBLIC_DIR = fileURLToPath(new URL("../../public/", import.meta.url));
const MANIFEST_FILE = fileURLToPath(new URL("../../assets.json", import.meta.url));
const SRC_DIR = fileURLToPath(new URL("../", import.meta.url));
const CLIENT_DIRECTORY = /(^|\/)_client\//;

function loadManifest(): AssetManifest {
  try {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `scripts/build-assets.ts`が`AssetManifest`の形で出力しているため。
    return JSON.parse(readFileSync(MANIFEST_FILE, "utf8")) as AssetManifest;
  } catch (err) {
    throw new Error("アセットの一覧（dist/assets.json）を読み取れません。", { cause: err });
  }
}

function loadAssets(manifest: AssetManifest): Map<string, Asset> {
  const assets = new Map<string, Asset>();
  for (const [name, version] of Object.entries(manifest.files)) {
    const contentType = CONTENT_TYPES[extname(name)];
    if (contentType == null) {
      throw new Error(`配信できないアセットです: ${name}`);
    }
    assets.set(name, { body: readFileSync(join(PUBLIC_DIR, name)), contentType, version });
  }
  return assets;
}

const manifest = loadManifest();
const assets = loadAssets(manifest);
const caches = new Map<string, AssetCache>();

export const I18N_VERSION = manifest.i18nVersion;

/**
 * 配信する全てのアセット（`dist/public/`のファイル）を返却する。
 *
 * @returns アセットの一覧。
 *   - `name`: `dist/public/`からの相対パス
 *   - `body`: ファイルの内容
 */
export function listAssets(): { readonly name: string; readonly body: Buffer }[] {
  return [...assets].map(([name, found]) => ({ name, body: found.body }));
}

function cacheControl(cache: AssetCache): string {
  if (cache.maxAge <= 0) {
    return "no-cache";
  }
  return `public, max-age=${cache.maxAge}${cache.immutable ? ", immutable" : ""}`;
}

/**
 * `ASSETS_PREFIX`で始まるパスへのリクエストにアセットで応答する。
 * GET・HEAD以外の場合は405、アセットがない場合は404、内容が変更されていない場合は304で応答する。
 * クエリの`v`がアセットのバージョンと一致する場合のみ、`asset()`で指定したキャッシュを許可する。
 * 既定は90日・`immutable`。
 */
export function serveAsset(req: Request, url: URL): Response {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  const name = url.pathname.slice(ASSETS_PREFIX.length);
  const found = assets.get(name);
  if (found == null) {
    return new Response("Not Found", { status: 404 });
  }

  const headers = new Headers({ "content-type": found.contentType, etag: `"${found.version}"` });
  // `v`が`version`と一致するURLでは内容を変更した場合に`v`の値も変更されるため、キャッシュを破棄させる必要はない。
  headers.set(
    "cache-control",
    url.searchParams.get("v") === found.version ? cacheControl(caches.get(name) ?? DEFAULT_CACHE) : "no-cache",
  );
  if (req.headers.get("if-none-match") === `"${found.version}"`) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(req.method === "HEAD" ? null : found.body, { headers });
}

/**
 * ページから読み込むアセットのURLを返却する。
 *
 * const style = asset(import.meta.resolve("./_client/style.css"));
 * const script = asset(import.meta.resolve("./_client/script.ts"));
 *
 * @param file `src/`の中の`_client/`にあるファイルのURL。
 *   それ以外のものやアセットの一覧（`dist/assets.json`）にないものの場合は例外をスローする。
 * @param options.cache URLの`v`がバージョンと一致する場合に、ブラウザに許可するキャッシュ。
 *   `maxAge`は秒数。
 *   同じファイルに異なる値を指定した場合は例外をスローする。
 */
export function asset(file: string, options: AssetOptions = {}): string {
  const path = fileURLToPath(file);
  const source = relative(SRC_DIR, path).split(sep).join("/");
  if (!path.startsWith(SRC_DIR) || !CLIENT_DIRECTORY.test(source)) {
    throw new Error(`アセットのパスが不正です: ${file}`);
  }

  const name = source.replace(CLIENT_DIRECTORY, "$1").replace(/\.ts$/, ".js");
  const found = assets.get(name);
  if (found == null) {
    throw new Error(`アセットが存在しません: ${name}`);
  }

  if (options.cache != null) {
    const current = caches.get(name);
    if (current != null && (current.maxAge !== options.cache.maxAge || current.immutable !== options.cache.immutable)) {
      throw new Error(`${name}に異なるcacheが指定されています。`);
    }
    caches.set(name, options.cache);
  }
  return assetUrl(name, found.version);
}
