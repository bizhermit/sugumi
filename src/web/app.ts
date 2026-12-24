import type { IncomingMessage, ServerResponse } from "node:http";
import { METHODS, type Method, type Middleware, type RouteHandler, type RouteMap } from "./routes.ts";
import { Readable } from "node:stream";
import { htmlDocument } from "./html-document.tsx";
import { Page } from "./page.ts";
import { appSlot, type AppContext } from "./context.ts";
import { serveAsset } from "./assets.ts";
import { ASSETS_PREFIX } from "./_shared/asset-url.ts";
import { serveStatic, staticPaths } from "./static.ts";
import { applySecurityHeaders } from "./security-headers.ts";
import {
  createCsrfToken,
  isSafeMethod,
  isSameOrigin,
  readCsrfToken,
  createCsrfCookie,
  verifyCsrfToken,
  csrfSlot,
} from "./csrf.ts";
import { HttpError, STATUS_TEXTS } from "./http-error.ts";
import { pipeline } from "node:stream/promises";
import { setImmediate } from "node:timers/promises";
import { formSlot, readForm } from "./form.ts";
import { remoteAddressSlot, resolveRemoteAddress } from "./remote-address.ts";
import { i18nSlot, resolveI18n } from "./i18n.ts";
import { parseRequestUrl } from "./request-url.ts";

// Nodeはリクエスト行とヘッダーを合計で16KBまで許容する。
// そのまま出力した場合はDockerが16KBを超過する行を分割するため、1行に1レコードの形が崩れる。
const MAX_LOGGED_URL_LENGTH = 1024;

function run(middleware: readonly Middleware[], handler: RouteHandler, req: Request): Promise<Response> {
  async function dispatch(index: number): Promise<Response> {
    const fn = middleware[index];
    if (fn == null) {
      const result = await handler(req);
      if (result instanceof Page) {
        return htmlDocument(req, result);
      }
      return result;
    }
    return await fn(req, () => dispatch(index + 1));
  }
  return dispatch(0);
}

function toRequest(req: IncomingMessage, url: URL): Request {
  const headers = new Headers();
  for (let i = 0; i + 1 < req.rawHeaders.length; i += 2) {
    headers.append(req.rawHeaders[i] ?? "", req.rawHeaders[i + 1] ?? "");
  }
  const method = req.method ?? "GET";
  const body = method === "GET" || method === "HEAD" ? null : Readable.toWeb(req);

  return new Request(url, {
    method,
    headers,
    body,
    duplex: "half",
  });
}

function isPrematureClose(err: unknown): boolean {
  return err instanceof Error && "code" in err && err.code === "ERR_STREAM_PREMATURE_CLOSE";
}

function createErrorResponse(status: number): Response {
  return new Response(STATUS_TEXTS[status] ?? "Error", { status });
}

async function handle(routes: RouteMap, app: AppContext, req: IncomingMessage, res: ServerResponse) {
  // --- リクエストの解析 ---
  const start = performance.now();
  const target = req.url ?? "";
  const url = parseRequestUrl(target);
  const method = req.method ?? "GET";
  // 解析不可の場合はパスもクエリも取得不可。受信したものをそのまま出力して調査可能にする。
  const requestFields =
    url == null
      ? { method, url: target.slice(0, MAX_LOGGED_URL_LENGTH) }
      : { method, path: url.pathname, query: [...url.searchParams.keys()] };
  const requestId = crypto.randomUUID();
  const logger = app.logger.child({ requestId });

  // --- ルートの処理 ---
  let response: Response;
  let setCookie: string | undefined;
  try {
    if (url == null) {
      throw new HttpError(400, "リクエストURLが不正です。");
    }
    const route = routes[url.pathname];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `Method`以外の文字列の場合も、ルートにないキーを参照して`undefined`を取得するのみであるため。
    const endpoint = route?.[method === "HEAD" ? "GET" : (method as Method)];
    if (url.pathname.startsWith(ASSETS_PREFIX)) {
      response = serveAsset(toRequest(req, url), url);
    } else if (route == null) {
      response = serveStatic(toRequest(req, url), url) ?? createErrorResponse(404);
    } else if (endpoint == null) {
      response = createErrorResponse(404);
    } else {
      const request = toRequest(req, url);
      if (!isSameOrigin(request)) {
        throw new HttpError(403, "同一オリジンからのリクエストではありません。");
      }
      let token = readCsrfToken(request);
      if (!isSafeMethod(method)) {
        const form = await readForm(request, endpoint.body);
        if (!verifyCsrfToken(form, token)) {
          throw new HttpError(403, "CSRFトークンが一致しません。");
        }
        formSlot.set(request, form);
      }
      const isNewToken = token == null;
      token ??= createCsrfToken();
      csrfSlot.set(request, token);
      remoteAddressSlot.set(request, resolveRemoteAddress(request.headers, req.socket.remoteAddress, app.trustProxy));
      appSlot.set(request, { ...app, logger });
      i18nSlot.set(request, resolveI18n(request));
      response = await run(endpoint.middleware ?? [], endpoint.handler, request);
      // ヘルスチェックのようにCookieを保持しないクライアントに毎回発行しないよう、ページ（`text/html`）で応答する場合のみ発行する。
      if (isNewToken && response.headers.get("content-type")?.startsWith("text/html")) {
        setCookie = createCsrfCookie(token);
      }
    }
  } catch (err) {
    if (err instanceof HttpError) {
      logger.warn(err.message, { ...requestFields, status: err.status, contentType: req.headers["content-type"] });
      response = createErrorResponse(err.status);
    } else {
      logger.error("リクエストの処理に失敗しました。", { err, ...requestFields });
      response = createErrorResponse(500);
    }
  }

  // --- レスポンスのヘッダー ---
  const headers = new Headers(response.headers);
  applySecurityHeaders(headers);
  if (setCookie != null) {
    headers.append("set-cookie", setCookie);
  }
  const record: Record<string, string | string[]> = Object.fromEntries(headers);
  const cookies = headers.getSetCookie();
  if (cookies.length > 0) {
    record["set-cookie"] = cookies;
  }
  if (!req.complete) {
    // ボディのないリクエストで接続を切断することを防止するため、受信済みのデータが`complete`に反映されるまで待機する。
    await setImmediate();
  }
  if (!req.complete) {
    // リクエストボディの受信が完了する前に応答した場合も、同じ接続の次のリクエストを待機させない。
    record["connection"] = "close";
  }
  res.writeHead(response.status, record);

  // --- レスポンスの送信 ---
  try {
    if (response.body == null || method === "HEAD") {
      await response.body?.cancel();
      res.end();
    } else {
      await pipeline(Readable.fromWeb(response.body), res);
    }
  } catch (err) {
    if (!isPrematureClose(err)) {
      logger.error("レスポンスの送信に失敗しました。", { err, ...requestFields });
    }
    res.destroy();
  }

  // --- アクセスログ ---
  logger.record("access", "リクエストを処理しました。", {
    ...requestFields,
    status: response.status,
    durationMs: Math.round((performance.now() - start) * 10) / 10,
  });
}

/**
 * NodeのHTTPサーバーに指定するリクエストハンドラーを返却する。
 * `routes`に次の誤りがある場合は、例外をスローする。
 * - `static/`のファイルとパスが重複する。
 * - GETに`body`を指定している。
 * - `body.maxBytes`が正の整数でない。
 *
 * @param app ハンドラーが`appSlot`で取得する値。
 *   `logger`はリクエストごとに`requestId`を付与したものに変更する。
 */
export function createApp(routes: RouteMap, app: AppContext) {
  for (const path of staticPaths()) {
    if (routes[path] != null) {
      throw new Error(`${path} : static/のファイルとパスが重複しています。`);
    }
  }
  for (const [path, route] of Object.entries(routes)) {
    for (const method of METHODS) {
      const body = route[method]?.body;
      if (body == null) continue;
      if (isSafeMethod(method)) {
        throw new Error(`[${method}] ${path} : bodyは指定できません。`);
      }
      // `NaN`の場合はリクエストボディの大きさとの比較が常に偽を返却するため上限なしで受信する。
      if (body.maxBytes != null && !(Number.isSafeInteger(body.maxBytes) && body.maxBytes > 0)) {
        throw new Error(
          `[${method}] ${path} : body.maxBytesには正の整数を指定してください（指定値: ${body.maxBytes}）。`,
        );
      }
    }
  }
  return (req: IncomingMessage, res: ServerResponse) => {
    void handle(routes, app, req, res);
  };
}
