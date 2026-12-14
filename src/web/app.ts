import type { IncomingMessage, ServerResponse } from "node:http";
import { METHODS, type Method, type Middleware, type RouteHandler, type RouteMap } from "./routes.ts";
import { Readable } from "node:stream";
import { htmlDocument, Page } from "./html-document.tsx";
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

// Nodeはリクエスト行とヘッダを合わせて16KBまで受け付ける。
// そのまま出すと、Dockerが16KBを超える行を分割し、1行に1レコードの形が崩れる。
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
  const start = performance.now();
  const target = req.url ?? "";
  const url = parseRequestUrl(target);
  const method = req.method ?? "GET";
  // 解析できなかった場合はパスもクエリも取り出せないため、調査できるように受け取ったものをそのまま出す。
  const requestFields =
    url == null
      ? { method, url: target.slice(0, MAX_LOGGED_URL_LENGTH) }
      : { method, path: url.pathname, query: [...url.searchParams.keys()] };
  const requestId = crypto.randomUUID();
  const logger = app.logger.child({ requestId });

  let response: Response;
  let setCookie: string | undefined;
  try {
    if (url == null) {
      throw new HttpError(400, "リクエストURLが不正です。");
    }
    const route = routes[url.pathname];
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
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
    // ボディのないリクエストで接続を閉じるのを防ぐため、受信済みのデータがcompleteに反映されるのを待つ。
    await setImmediate();
  }
  if (!req.complete) {
    // リクエストボディを受け取り終える前に応答した場合でも、同じ接続の次のリクエストを待機させない。
    record["connection"] = "close";
  }
  res.writeHead(response.status, record);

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

  logger.info("リクエストを処理しました。", {
    ...requestFields,
    status: response.status,
    durationMs: Math.round((performance.now() - start) * 10) / 10,
  });
}

export function createApp(routes: RouteMap, app: AppContext) {
  for (const path of staticPaths()) {
    if (routes[path] != null) {
      throw new Error(`static${path}とルートの${path}が重複しています。`);
    }
  }
  for (const [path, route] of Object.entries(routes)) {
    for (const method of METHODS) {
      const body = route[method]?.body;
      if (body == null) continue;
      if (isSafeMethod(method)) {
        throw new Error(`${path}の${method}にbodyは指定できません。`);
      }
      // NaNだとリクエストボディの大きさとの比較が常に偽になり、上限なしで受け取れてしまう。
      if (body.maxBytes != null && !(Number.isSafeInteger(body.maxBytes) && body.maxBytes > 0)) {
        throw new Error(`${path}の${method}のbody.maxBytesが正の整数ではありません。`);
      }
    }
  }
  return (req: IncomingMessage, res: ServerResponse) => {
    void handle(routes, app, req, res);
  };
}
