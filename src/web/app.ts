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
import { finished, pipeline } from "node:stream/promises";
import { setImmediate } from "node:timers/promises";
import { formSlot, readForm } from "./form.ts";
import { remoteAddressSlot, resolveRemoteAddress } from "./remote-address.ts";
import { i18nSlot, resolveI18n } from "./i18n.ts";
import { parseRequestUrl } from "./request-url.ts";
import type { LogFields, Logger } from "../lib/logger.ts";
import type { Slot } from "./slot.ts";

// Nodeはリクエスト行とヘッダーを合計で16KBまで許容する。
// そのまま出力した場合はDockerが16KBを超過する行を分割するため、1行に1レコードの形が崩れる。
const MAX_LOGGED_URL_LENGTH = 1024;

export type RequestEndInfo = {
  /**
   * `requestId`を付与したロガー。リクエストの処理中に出力したレコードと同じ`requestId`で出力する。
   */
  readonly logger: Logger;
  /**
   * スロットの値を取得する関数。次の場合は`undefined`を返却する。
   * - スロットに値が設定されていない場合
   * - ルートのミドルウェアとハンドラーにリクエストを渡す前に応答を決定した場合。
   *   不正なURL、アセット、静的ファイル、404、リクエストの検証での拒否（403・413等）が該当する。
   */
  readonly findSlotValue: <T>(slot: Slot<T>) => T | undefined;
  /**
   * ログに出力するリクエストの内容。
   * - URLを解析可能な場合: `method`・`path`・`query`（クエリのキーの配列）
   * - URLを解析不可の場合: `method`・`url`（受信したURLの先頭1024文字）
   */
  readonly requestFields: LogFields;
  /**
   * 接続元のIPアドレス。解決不可の場合は`undefined`。
   */
  readonly remoteAddress: string | undefined;
  /**
   * レスポンスのステータスコード。
   * `completed`が`false`の場合は、送信を中断したレスポンスのステータスコード。
   */
  readonly status: number;
  /**
   * レスポンスの送信が完了したかどうか。
   * 送信の途中でクライアントが切断した場合と、送信に失敗した場合は`false`。
   */
  readonly completed: boolean;
  /**
   * リクエストの受信からレスポンスの送信の完了までの時間。単位はミリ秒で、小数第1位まで。
   * `completed`が`false`の場合は、送信を中断するまでの時間。
   */
  readonly durationMs: number;
};

export type AppHooks = {
  /**
   * リクエストの終了時に、リクエストごとに1回呼び出す関数。
   * リクエストの終了は、レスポンスの送信が完了するか中断された時点。
   * ルートに一致しなかったリクエスト（不正なURL、アセット、静的ファイル、404）でも呼び出す。
   * 例外をスローした場合と、返却した`Promise`が拒否された場合は、エラーログを出力する。
   * 返却した`Promise`の完了は、後続のリクエストの処理もサーバーの停止も待機しない。
   */
  readonly onRequestEnd?: (info: RequestEndInfo) => void | Promise<void>;
};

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

function readForwardedFor(req: IncomingMessage): string | undefined {
  const value = req.headers["x-forwarded-for"];
  // Nodeは同名のヘッダーを`, `で連結した文字列にする。型の上では配列も含まれるため、同じ形に変換する。
  return Array.isArray(value) ? value.join(", ") : value;
}

function isPrematureClose(err: unknown): boolean {
  return err instanceof Error && "code" in err && err.code === "ERR_STREAM_PREMATURE_CLOSE";
}

function createErrorResponse(status: number): Response {
  return new Response(STATUS_TEXTS[status] ?? "Error", { status });
}

async function send(req: IncomingMessage, res: ServerResponse, response: Response, setCookie?: string): Promise<void> {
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

  if (response.body == null || req.method === "HEAD") {
    await response.body?.cancel();
    res.end();
    await finished(res);
  } else {
    await pipeline(Readable.fromWeb(response.body), res);
  }
}

async function handle(
  routes: RouteMap,
  app: AppContext,
  logger: Logger,
  remoteAddress: string | undefined,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<{ readonly request: Request | undefined; readonly requestFields: LogFields }> {
  // --- リクエストの解析 ---
  const target = req.url ?? "";
  const url = parseRequestUrl(target);
  const method = req.method ?? "GET";
  // 解析不可の場合はパスもクエリも取得不可。受信したものをそのまま出力して調査可能にする。
  const requestFields =
    url == null
      ? { method, url: target.slice(0, MAX_LOGGED_URL_LENGTH) }
      : { method, path: url.pathname, query: [...url.searchParams.keys()] };

  // --- ルートの処理 ---
  let routed: Request | undefined;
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
      remoteAddressSlot.set(request, remoteAddress);
      appSlot.set(request, { ...app, logger });
      i18nSlot.set(request, resolveI18n(request));
      routed = request;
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

  // --- レスポンスの送信 ---
  try {
    try {
      await send(req, res, response, setCookie);
    } catch (err) {
      if (res.headersSent) {
        throw err;
      }
      // `Headers`が受理する値でも、Nodeが拒否する値（制御文字等）がある。ハンドラーが返却したヘッダーを使用せずに応答する。
      logger.error("レスポンスのヘッダーの送信に失敗しました。", { err, ...requestFields });
      await response.body?.cancel();
      await send(req, res, createErrorResponse(500));
    }
  } catch (err) {
    if (!isPrematureClose(err)) {
      logger.error("レスポンスの送信に失敗しました。", { err, ...requestFields });
    }
    res.destroy();
  }

  return { request: routed, requestFields };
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
 * @param hooks リクエストの処理の節目で呼び出す関数（フック）。
 *   省略した場合は何も呼び出さない。
 */
export function createApp(routes: RouteMap, app: AppContext, hooks: AppHooks = {}) {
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
  async function onRequestEnd(info: RequestEndInfo): Promise<void> {
    try {
      await hooks.onRequestEnd?.(info);
    } catch (err) {
      info.logger.error("onRequestEndの実行に失敗しました。", { err, ...info.requestFields });
    }
  }
  return (req: IncomingMessage, res: ServerResponse) => {
    const start = performance.now();
    const logger = app.logger.child({ requestId: crypto.randomUUID() });
    // ソケットのアドレスは切断された後は取得不可であるため、レスポンスの送信後ではなく受信の時点で解決する。
    const remoteAddress = resolveRemoteAddress(readForwardedFor(req), req.socket.remoteAddress, app.trustProxy);
    void handle(routes, app, logger, remoteAddress, req, res).then(({ request, requestFields }) =>
      onRequestEnd({
        logger,
        findSlotValue: (slot) => (request == null ? undefined : slot.find(request)),
        requestFields,
        remoteAddress,
        status: res.statusCode,
        completed: res.writableFinished,
        durationMs: Math.round((performance.now() - start) * 10) / 10,
      }),
    );
  };
}
