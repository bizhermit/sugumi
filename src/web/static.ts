import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const STATIC_DIR = fileURLToPath(new URL("../../../static/", import.meta.url));

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

const VALID_NAME = /^[\w.-]+$/;

// 配信する名前の内`.`で始まるものを列挙する。`.DS_Store`等を誤って公開しないよう、それ以外は読み込まない。
const DOT_NAMES = new Set([".well-known"]);

type StaticFile = {
  readonly body: Buffer;
  readonly contentType: string;
  readonly etag: string;
};

function loadFiles(dir: string): Map<string, StaticFile> {
  let entries;
  try {
    entries = readdirSync(dir, { recursive: true, withFileTypes: true });
  } catch (err) {
    throw new Error("static/がありません。", { cause: err });
  }

  const result = new Map<string, StaticFile>();
  for (const entry of entries) {
    const path = join(entry.parentPath, entry.name);
    const names = relative(dir, path).split(sep);
    if (names.some((name) => name.startsWith(".") && !DOT_NAMES.has(name))) continue;
    const pathname = `/${names.join("/")}`;
    // シンボリックリンクは、次の`isFile()`が`false`を返却するため配信されない。配信されないことを検出可能にするためエラーにする。
    if (entry.isSymbolicLink()) {
      throw new Error(`static${pathname}は配信できないシンボリックリンクです。`);
    }
    if (!entry.isFile()) continue;
    if (!names.every((name) => VALID_NAME.test(name))) {
      throw new Error(`static${pathname}は、URLに使用できない文字を含みます。`);
    }
    const contentType = CONTENT_TYPES[extname(entry.name)];
    if (contentType == null) {
      throw new Error(`static${pathname}は、配信できない種類のファイルです。`);
    }
    const body = readFileSync(path);
    const hash = createHash("sha256").update(body).digest("hex").slice(0, 16);
    result.set(pathname, { body, contentType, etag: `"${hash}"` });
  }
  return result;
}

const files = loadFiles(STATIC_DIR);

/**
 * `static/`のファイルを配信するURLのパス（`/favicon.ico`等）を全て返却する。
 */
export function staticPaths(): string[] {
  return [...files.keys()];
}

/**
 * `static/`のファイルで応答する。内容が変更されていない場合は、304で応答する。
 *
 * @returns レスポンス。
 *   - `url.pathname`に対応するファイルがない場合: `undefined`
 *   - GET・HEAD以外の場合: 405のレスポンス
 *   - 上記以外の場合: ファイルを配信するレスポンス
 */
export function serveStatic(req: Request, url: URL): Response | undefined {
  const found = files.get(url.pathname);
  if (found == null) return undefined;
  if (req.method !== "GET" && req.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD" } });
  }
  // URLにハッシュを付与不可であるため、内容を変更した場合に古いものが保持されないように毎回ETagで確認する。
  const headers = new Headers({ "content-type": found.contentType, etag: found.etag, "cache-control": "no-cache" });
  if (req.headers.get("if-none-match") === found.etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(req.method === "HEAD" ? null : found.body, { headers });
}
