import assert from "node:assert/strict";
import { Agent, request as httpRequest } from "node:http";
import { connect } from "node:net";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { createDb } from "../../src/lib/db.ts";
import { createLogger } from "../../src/lib/logger.ts";
import { CSRF_FIELD_NAME } from "../../src/web/_shared/csrf.ts";
import { ASSETS_PREFIX } from "../../src/web/_shared/asset-url.ts";
import { createApp, type RequestEndInfo } from "../../src/web/app.ts";
import { DEFAULT_MAX_BODY_BYTES, formSlot } from "../../src/web/form.ts";
import { remoteAddressSlot } from "../../src/web/remote-address.ts";
import { middleware, type Middleware, type RouteHandler, type RouteMap } from "../../src/web/routes.ts";
import { TEST_LOGIN_LIMITS, TEST_SESSION_LIMITS } from "./helpers/limits.ts";
import { createTestLogger } from "./helpers/logger.ts";
import { listenTestServer, startTestServer, type TestServer } from "./helpers/server.ts";
import { createWaiter } from "./helpers/wait.ts";

describe("createApp", () => {
  let server: TestServer;

  before(async () => {
    // DBを使用しないため、接続不可のURLを使用する。
    server = await startTestServer(createDb("postgres://localhost/unused", createTestLogger()));
  });

  after(async () => {
    await server.close();
  });

  it("[GET] /healthz : 200 OK", async () => {
    const res = await fetch(`${server.baseUrl}/healthz`);
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "OK");
  });

  it("[GET] /healthz : CSRF Cookieを発行しない", async () => {
    const res = await fetch(`${server.baseUrl}/healthz`);
    assert.equal(res.headers.getSetCookie().length, 0);
  });

  it("[GET] /login : CSRF Cookieを発行する", async () => {
    const res = await fetch(`${server.baseUrl}/login`);
    assert.equal(res.status, 200);
    assert.ok(res.headers.getSetCookie().some((cookie) => cookie.startsWith("__Host-csrf=")));
  });

  it("[GET] / : 302 → /login", async () => {
    const res = await fetch(`${server.baseUrl}/`, { redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/login");
  });

  it("[GET] /unknown : 404 NotFound", async () => {
    const res = await fetch(`${server.baseUrl}/unknown`);
    assert.equal(res.status, 404);
  });
});

const dataLength: RouteHandler = (req) => {
  const data = formSlot.get(req).get("data");
  return new Response(String(typeof data === "string" ? data.length : -1));
};

const ok: RouteHandler = () => new Response("OK");

const CSRF_TOKEN = "a".repeat(43);

function postForm(server: TestServer, path: string, length: number): Promise<Response> {
  return fetch(`${server.baseUrl}${path}`, {
    method: "POST",
    headers: {
      "sec-fetch-site": "same-origin",
      cookie: `__Host-csrf=${CSRF_TOKEN}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ [CSRF_FIELD_NAME]: CSRF_TOKEN, data: "x".repeat(length) }).toString(),
  });
}

function sendUntilClosed(port: number, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let received = "";
    // 非ASCIIのバイトをそのまま送信可能にするため、1文字を1バイトにする。
    const socket = connect(port, "127.0.0.1", () => socket.write(request, "latin1"));
    socket.setEncoding("latin1");
    socket.on("data", (chunk: string) => {
      received += chunk;
    });
    socket.on("error", reject);
    socket.on("close", () => {
      resolve(received);
    });
  });
}

function sendUntilHead(port: number, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let received = "";
    const socket = connect(port, "127.0.0.1", () => socket.write(request, "latin1"));
    socket.setEncoding("latin1");
    socket.on("data", (chunk: string) => {
      received += chunk;
      const end = received.indexOf("\r\n\r\n");
      if (end !== -1) {
        socket.destroy();
        resolve(received.slice(0, end));
      }
    });
    socket.on("error", reject);
    socket.on("close", () => reject(new Error("応答のヘッダーを受信する前に、接続が切断されました。")));
  });
}

type KeepAliveResponse = {
  readonly status: number | undefined;
  readonly connection: string | undefined;
  /**
   * 前のリクエストと同じ接続で送信した場合は`true`。
   */
  readonly reusedSocket: boolean;
};

function requestWith(
  agent: Agent,
  server: TestServer,
  options: { readonly method?: string; readonly path: string; readonly headers?: Record<string, string> },
): Promise<KeepAliveResponse> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(server.baseUrl, { agent, ...options }, (res) => {
      res.resume();
      res.on("end", () => {
        resolve({ status: res.statusCode, connection: res.headers.connection, reusedSocket: req.reusedSocket });
      });
    });
    req.on("error", reject);
    req.end();
  });
}

describe("`createApp`: `Endpoint`の設定", () => {
  const db = createDb("postgres://localhost/unused", createTestLogger());
  const calls: string[] = [];

  function record(name: string): Middleware {
    return (_req, next) => {
      calls.push(name);
      return next();
    };
  }

  const routes: RouteMap = middleware([record("group")], {
    "/default": { POST: { handler: dataLength } },
    "/small": { POST: { body: { maxBytes: 1024 }, handler: dataLength } },
    "/large": { POST: { body: { maxBytes: 2 * DEFAULT_MAX_BODY_BYTES }, handler: dataLength } },
    "/order": {
      GET: {
        middleware: [record("endpoint")],
        handler: () => {
          calls.push("handler");
          return new Response("OK");
        },
      },
    },
  });

  let server: TestServer;

  before(async () => {
    server = await startTestServer(db, routes);
  });

  after(async () => {
    await server.close();
  });

  it("`body`を指定しない場合は、`DEFAULT_MAX_BODY_BYTES`を超過するリクエストボディに413で応答する", async () => {
    assert.equal((await postForm(server, "/default", 100)).status, 200);
    assert.equal((await postForm(server, "/default", DEFAULT_MAX_BODY_BYTES)).status, 413);
  });

  it("`body.maxBytes`を超過するリクエストボディには413で応答する", async () => {
    assert.equal((await postForm(server, "/small", 100)).status, 200);
    assert.equal((await postForm(server, "/small", 2000)).status, 413);
  });

  it("`body.maxBytes`を既定より大きくした場合は、既定の上限を超過するリクエストボディも受信する", async () => {
    const accepted = await postForm(server, "/large", DEFAULT_MAX_BODY_BYTES);
    assert.equal(accepted.status, 200);
    assert.equal(await accepted.text(), String(DEFAULT_MAX_BODY_BYTES));
  });

  it("`middleware()`で設定したミドルウェア、`Endpoint`の`middleware`、`handler`の順に実行する", async () => {
    calls.length = 0;
    assert.equal((await fetch(`${server.baseUrl}/order`)).status, 200);
    assert.deepEqual(calls, ["group", "endpoint", "handler"]);
  });

  it("GETに`body`を指定した場合は、起動時に例外をスローする", async () => {
    await assert.rejects(
      startTestServer(db, { "/x": { GET: { body: {}, handler: ok } } }),
      /\[GET\] \/x : bodyは指定できません。$/,
    );
  });

  it("`body.maxBytes`が正の整数でない場合は、起動時に例外をスローする", async () => {
    await Promise.all(
      [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY].map((maxBytes) =>
        assert.rejects(
          startTestServer(db, { "/x": { POST: { body: { maxBytes }, handler: ok } } }),
          new RegExp(`\\[POST\\] /x : body\\.maxBytesには正の整数を指定してください（指定値: ${maxBytes}）。$`),
          String(maxBytes),
        ),
      ),
    );
  });
});

describe("`createApp`: リクエストボディの受信が完了する前の応答", () => {
  let server: TestServer;

  before(async () => {
    server = await startTestServer(createDb("postgres://localhost/unused", createTestLogger()), {
      "/post": { POST: { handler: ok } },
    });
  });

  after(async () => {
    await server.close();
  });

  it("リクエストボディの受信が完了する前に、応答した場合は接続を切断する", async () => {
    const { port, host } = new URL(server.baseUrl);
    // リクエストボディを意図的に送信せず、受信が完了していない状態にする。
    const received = await sendUntilClosed(
      Number(port),
      [
        "POST /post HTTP/1.1",
        `Host: ${host}`,
        "Sec-Fetch-Site: same-origin",
        "Content-Type: application/x-www-form-urlencoded",
        `Content-Length: ${DEFAULT_MAX_BODY_BYTES + 1}`,
        "",
        "",
      ].join("\r\n"),
    );
    assert.match(received, /^HTTP\/1\.1 413 /);
    assert.match(received, /^connection: close\r$/im);
  });

  it("リクエストボディの受信が完了してから、応答した場合は接続を切断しない", async () => {
    const res = await postForm(server, "/post", 100);
    assert.equal(res.status, 200);
    assert.notEqual(res.headers.get("connection"), "close");
  });

  for (const { name, status, ...options } of [
    { name: "ルートにないパスの404", status: 404, path: "/nothing" },
    { name: "ルートにないメソッドの404", status: 404, path: "/post" },
    { name: "静的ファイル", status: 200, path: "/robots.txt" },
    { name: "アセット", status: 404, path: `${ASSETS_PREFIX}nothing.js` },
    { name: "不正なリクエストURLの400", status: 400, path: "//" },
    {
      name: "同一オリジンでないリクエストの403",
      status: 403,
      method: "POST",
      path: "/post",
      headers: { "sec-fetch-site": "cross-site" },
    },
  ]) {
    it(`ボディのないリクエストには、ルートの\`handler\`を経由せずに応答した場合も接続を切断しない: ${name}`, async () => {
      const agent = new Agent({ keepAlive: true, maxSockets: 1 });
      try {
        const first = await requestWith(agent, server, options);
        assert.equal(first.status, status);
        assert.equal(first.connection, "keep-alive");
        const second = await requestWith(agent, server, options);
        assert.equal(second.status, status);
        assert.equal(second.reusedSocket, true);
      } finally {
        agent.destroy();
      }
    });
  }

  it("ヘッダーと一緒に受信したリクエストボディは、読み込まずに応答した場合も接続を切断しない", async () => {
    const { port, host } = new URL(server.baseUrl);
    const head = await sendUntilHead(
      Number(port),
      ["POST /nothing HTTP/1.1", `Host: ${host}`, "Content-Length: 3", "", "abc"].join("\r\n"),
    );
    assert.match(head, /^HTTP\/1\.1 404 /);
    assert.match(head, /^connection: keep-alive$/im);
  });
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

describe("`createApp`: 不正なリクエストURL", () => {
  const lines: string[] = [];
  let server: TestServer;

  before(async () => {
    const logger = createLogger({ level: "info", format: "json", write: (line) => lines.push(line) });
    server = await startTestServer(
      createDb("postgres://localhost/unused", createTestLogger()),
      { "/ok": { GET: { handler: ok } } },
      logger,
      {},
    );
  });

  after(async () => {
    await server.close();
  });

  // `fetch`はURLを正規化してから送信するため、リクエストを直接記述して送信する。
  function get(target: string): Promise<string> {
    const { port, host } = new URL(server.baseUrl);
    return sendUntilClosed(Number(port), `GET ${target} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
  }

  function logged(): Record<string, unknown>[] {
    return lines.map((line) => {
      const record: unknown = JSON.parse(line);
      assert.ok(isRecord(record));
      return record;
    });
  }

  it("`/`で始まるパスとクエリの形でないURLには400で応答する", async () => {
    const targets = [
      "//",
      "///",
      "//host/ok",
      "/\\host/ok",
      "/ok\\x",
      "http://host/ok",
      "http://[",
      "*",
      "/ok#a",
      "/ok?a#b",
      "/#",
    ];
    await Promise.all(
      targets.map(async (target) => {
        assert.match(await get(target), /^HTTP\/1\.1 400 /, target);
      }),
    );
  });

  it("制御文字や非ASCIIの文字を含むURLには400で応答する", async () => {
    const targets = ["/ok\tx", "/ok\0x", "/ok\x7fx", "/ok\xe9"];
    await Promise.all(
      targets.map(async (target) => {
        assert.match(await get(target), /^HTTP\/1\.1 400 /, JSON.stringify(target));
      }),
    );
  });

  it("400で応答した後も、後続のリクエストを処理する", async () => {
    assert.match(await get("//"), /^HTTP\/1\.1 400 /);
    assert.match(await get("/ok?a=1"), /^HTTP\/1\.1 200 /);
  });

  it("400の応答にもセキュリティヘッダーを設定する", async () => {
    const received = await get("//");
    assert.match(received, /^content-security-policy: /im);
    assert.match(received, /^content-type: text\/plain/im);
    assert.match(received, /\r\nBad Request\r\n/);
  });

  it("受信したURLを警告に`url`として1行で出力する", async () => {
    // そのまま行に出力された場合に、レコードを途中で閉じて別のレコードを追加可能な文字列。
    const target = '//x"}\\{"level":"error","msg":"x"}';
    lines.length = 0;
    assert.match(await get(target), /^HTTP\/1\.1 400 /);
    const [warning, ...rest] = logged();
    assert.deepEqual(rest, []);
    assert.ok(lines.every((line) => !line.includes("\n")));

    assert.equal(warning?.["level"], "warn");
    assert.equal(warning["type"], "app");
    assert.equal(warning["msg"], "リクエストURLが不正です。");
    assert.equal(warning["url"], target);
    assert.equal(warning["status"], 400);
  });

  it("ログに出力するURLは、1024文字で切り詰める", async () => {
    const target = `//${"a".repeat(5000)}`;
    lines.length = 0;
    assert.match(await get(target), /^HTTP\/1\.1 400 /);
    const [warning] = logged();
    assert.equal(warning?.["url"], target.slice(0, 1024));
  });
});

describe("`createApp`: `onRequestEnd`", () => {
  const ADDRESS = "203.0.113.50";
  const SLOW_MS = 50;
  const STREAM_INTERVAL_MS = 20;
  const STREAM_CHUNKS = 3;
  // タイマーは指定した時間より僅かに早く完了することがあるため、経過時間の下限に設定する余裕。
  const TIMER_MARGIN_MS = 5;
  const calls: RequestEndInfo[] = [];
  const lines: string[] = [];
  const waiter = createWaiter();
  let hookBehavior: "throw" | "reject" | "pending" | undefined;
  let addressInHandler: string | undefined;
  let server: TestServer;

  before(async () => {
    const logger = createLogger({
      level: "info",
      format: "json",
      write: (line) => {
        lines.push(line);
        waiter.notify();
      },
    });
    server = await startTestServer(
      createDb("postgres://localhost/unused", createTestLogger()),
      {
        "/ok": {
          GET: {
            handler: (req) => {
              addressInHandler = remoteAddressSlot.get(req);
              return new Response("OK");
            },
          },
          POST: { handler: ok, body: { maxBytes: 16 } },
        },
        "/slow": {
          GET: {
            handler: async () => {
              await sleep(SLOW_MS);
              return new Response("OK");
            },
          },
        },
        "/redirect": { GET: { handler: () => new Response(null, { status: 303, headers: { Location: "/ok" } }) } },
        "/stream": {
          GET: {
            handler: () => {
              let sent = 0;
              return new Response(
                new ReadableStream<Uint8Array>({
                  async pull(controller) {
                    await sleep(STREAM_INTERVAL_MS);
                    sent += 1;
                    controller.enqueue(new TextEncoder().encode("x".repeat(1024)));
                    if (sent >= STREAM_CHUNKS) controller.close();
                  },
                }),
              );
            },
          },
        },
        "/throw": {
          GET: {
            handler: () => {
              throw new Error("ハンドラーの失敗");
            },
          },
        },
        "/invalid-header": { GET: { handler: () => new Response("OK", { headers: { "x-test": "a\u0001b" } }) } },
      },
      logger,
      {
        onRequestEnd: (info) => {
          calls.push(info);
          info.logger.info("フックを実行しました。");
          if (hookBehavior === "throw") {
            throw new Error("フックの失敗");
          }
          if (hookBehavior === "reject") {
            return Promise.reject(new Error("フックの失敗"));
          }
          return hookBehavior === "pending" ? new Promise<void>(() => {}) : undefined;
        },
      },
    );
  });

  after(async () => {
    await server.close();
  });

  // フックはレスポンスの送信が完了してから呼び出されるため、レスポンスを受信した時点では呼び出されていないことがある。
  async function request(send: () => Promise<unknown>): Promise<RequestEndInfo> {
    calls.length = 0;
    lines.length = 0;
    await send();
    return await waiter.waitFor(() => calls[0]);
  }

  function records(): Record<string, unknown>[] {
    return lines.map((line) => {
      const record: unknown = JSON.parse(line);
      assert.ok(isRecord(record));
      return record;
    });
  }

  function raw(target: string): Promise<string> {
    const { port, host } = new URL(server.baseUrl);
    return sendUntilClosed(
      Number(port),
      `GET ${target} HTTP/1.1\r\nHost: ${host}\r\nX-Forwarded-For: ${ADDRESS}\r\nConnection: close\r\n\r\n`,
    );
  }

  it("ルートに一致したリクエストでは、`findSlotValue`がハンドラーに渡したリクエストのスロットの値を返却する", async () => {
    const info = await request(() =>
      fetch(`${server.baseUrl}/ok?a=1&b=2`, { headers: { "x-forwarded-for": ADDRESS } }),
    );
    assert.equal(info.status, 200);
    assert.equal(info.findSlotValue(remoteAddressSlot), ADDRESS);
    assert.equal(info.findSlotValue(formSlot), undefined);
    assert.deepEqual(info.requestFields, { method: "GET", path: "/ok", query: ["a", "b"] });
    assert.equal(info.remoteAddress, ADDRESS);
    assert.equal(addressInHandler, ADDRESS);
    assert.equal(Math.round(info.durationMs * 10) / 10, info.durationMs);
  });

  it("`durationMs`は、ハンドラーの処理時間を含む", async () => {
    const info = await request(() => fetch(`${server.baseUrl}/slow`));
    assert.ok(info.durationMs >= SLOW_MS - TIMER_MARGIN_MS, `durationMs: ${info.durationMs}`);
  });

  it("ストリームのレスポンスは送信が完了してから呼び出し、`durationMs`は送信の時間を含む", async () => {
    const info = await request(async () => {
      const res = await fetch(`${server.baseUrl}/stream`);
      await res.arrayBuffer();
    });
    assert.equal(info.completed, true);
    assert.ok(
      info.durationMs >= STREAM_INTERVAL_MS * STREAM_CHUNKS - TIMER_MARGIN_MS,
      `durationMs: ${info.durationMs}`,
    );
  });

  it("ボディのないレスポンスも、送信が完了してから呼び出す", async () => {
    const info = await request(() => fetch(`${server.baseUrl}/redirect`, { redirect: "manual" }));
    assert.equal(info.status, 303);
    assert.equal(info.completed, true);
  });

  it("クライアントが受信の途中で切断した場合も呼び出し、`completed`が`false`で、送信を開始したステータスと受信の時点で解決した接続元を渡す", async () => {
    calls.length = 0;
    const { port, host } = new URL(server.baseUrl);
    await new Promise<void>((resolve) => {
      const socket = connect(Number(port), "127.0.0.1", () => {
        socket.write(`GET /stream HTTP/1.1\r\nHost: ${host}\r\n\r\n`);
      });
      socket.once("data", () => {
        socket.destroy();
        resolve();
      });
    });
    const info = await waiter.waitFor(() => calls[0]);
    assert.equal(info.completed, false);
    assert.equal(info.status, 200);
    assert.equal(info.remoteAddress, "127.0.0.1");
  });

  it("ハンドラーが例外をスローした500でも呼び出し、`findSlotValue`がスロットの値を返却する", async () => {
    const info = await request(() => fetch(`${server.baseUrl}/throw`, { headers: { "x-forwarded-for": ADDRESS } }));
    assert.equal(info.status, 500);
    assert.equal(info.findSlotValue(remoteAddressSlot), ADDRESS);
  });

  for (const { name, path, status } of [
    { name: "ルートにないパスの404", path: "/nothing", status: 404 },
    { name: "静的ファイル", path: "/robots.txt", status: 200 },
    { name: "アセット", path: `${ASSETS_PREFIX}nothing.js`, status: 404 },
  ]) {
    it(`ルートに一致しなかったリクエストでも呼び出し、\`findSlotValue\`は\`undefined\`を返却する: ${name}`, async () => {
      const call = await request(() => fetch(`${server.baseUrl}${path}`, { headers: { "x-forwarded-for": ADDRESS } }));
      assert.equal(call.status, status);
      assert.equal(call.findSlotValue(remoteAddressSlot), undefined);
      assert.deepEqual(call.requestFields, { method: "GET", path, query: [] });
      assert.equal(call.remoteAddress, ADDRESS);
    });
  }

  it("ルートにないメソッドの404でも呼び出し、`findSlotValue`は`undefined`を返却する", async () => {
    const info = await request(() =>
      fetch(`${server.baseUrl}/ok`, { method: "DELETE", headers: { "x-forwarded-for": ADDRESS } }),
    );
    assert.equal(info.status, 404);
    assert.equal(info.findSlotValue(remoteAddressSlot), undefined);
    assert.deepEqual(info.requestFields, { method: "DELETE", path: "/ok", query: [] });
    assert.equal(info.remoteAddress, ADDRESS);
  });

  it("不正なリクエストURLの400でも呼び出し、`requestFields`には受信したURLを渡す", async () => {
    const info = await request(() => raw("//x"));
    assert.equal(info.status, 400);
    assert.equal(info.findSlotValue(remoteAddressSlot), undefined);
    assert.deepEqual(info.requestFields, { method: "GET", url: "//x" });
    assert.equal(info.remoteAddress, ADDRESS);
  });

  it("`requestFields`に渡すURLは、1024文字で切り詰める", async () => {
    const target = `//${"a".repeat(5000)}`;
    const info = await request(() => raw(target));
    assert.deepEqual(info.requestFields, { method: "GET", url: target.slice(0, 1024) });
  });

  it("Nodeが拒否する値のヘッダーをハンドラーが返却した場合は、そのヘッダーなしの500で応答して呼び出す", async () => {
    let res: Response | undefined;
    const info = await request(async () => {
      res = await fetch(`${server.baseUrl}/invalid-header`, { headers: { "x-forwarded-for": ADDRESS } });
    });
    assert.equal(res?.status, 500);
    assert.equal(await res.text(), "Internal Server Error");
    assert.equal(res.headers.get("x-test"), null);
    assert.ok(res.headers.get("content-security-policy") != null);
    assert.equal(info.status, 500);
    assert.equal(info.completed, true);
    assert.equal(info.findSlotValue(remoteAddressSlot), ADDRESS);
    const failure = await waiter.waitFor(() => records().find((record) => record["level"] === "error"));
    assert.equal(failure["msg"], "レスポンスのヘッダーの送信に失敗しました。");
    assert.equal(failure["path"], "/invalid-header");
  });

  for (const { name, status, site, body } of [
    { name: "同一オリジンでない403", status: 403, site: "cross-site", body: "a=1" },
    { name: "CSRFトークンが一致しない403", status: 403, site: "same-origin", body: "a=1" },
    { name: "リクエストボディが上限を超過した413", status: 413, site: "same-origin", body: `a=${"x".repeat(32)}` },
  ]) {
    it(`ハンドラーに渡す前に拒否したリクエストでも呼び出し、\`findSlotValue\`は\`undefined\`を返却する: ${name}`, async () => {
      const call = await request(() =>
        fetch(`${server.baseUrl}/ok`, {
          method: "POST",
          headers: {
            "sec-fetch-site": site,
            "x-forwarded-for": ADDRESS,
            "content-type": "application/x-www-form-urlencoded",
          },
          body,
        }),
      );
      assert.equal(call.status, status);
      assert.equal(call.findSlotValue(remoteAddressSlot), undefined);
      assert.deepEqual(call.requestFields, { method: "POST", path: "/ok", query: [] });
      assert.equal(call.remoteAddress, ADDRESS);
    });
  }

  it("`logger`は、リクエストの処理中のログと同じ`requestId`で出力する", async () => {
    await request(() => raw("//x"));
    const [warning, hook] = await waiter.waitFor(() => (lines.length >= 2 ? records() : undefined));
    assert.equal(warning?.["msg"], "リクエストURLが不正です。");
    assert.equal(hook?.["msg"], "フックを実行しました。");
    assert.equal(typeof warning["requestId"], "string");
    assert.equal(hook["requestId"], warning["requestId"]);
  });

  for (const { name, behavior } of [
    { name: "例外をスローした場合", behavior: "throw" },
    { name: "返却した`Promise`が拒否された場合", behavior: "reject" },
  ] as const) {
    it(`${name}は、エラーログを出力して後続のリクエストを処理する`, async () => {
      hookBehavior = behavior;
      try {
        await request(() => fetch(`${server.baseUrl}/ok`));
        const failure = await waiter.waitFor(() => records().find((record) => record["level"] === "error"));
        assert.equal(failure["msg"], "onRequestEndの実行に失敗しました。");
        assert.equal(failure["path"], "/ok");
        assert.ok(isRecord(failure["err"]));
        assert.equal(failure["err"]["message"], "フックの失敗");
      } finally {
        hookBehavior = undefined;
      }
      const info = await request(() => fetch(`${server.baseUrl}/ok`));
      assert.equal(info.status, 200);
    });
  }

  it("返却した`Promise`が完了しない場合も、後続のリクエストを処理する", async () => {
    hookBehavior = "pending";
    try {
      await request(() => fetch(`${server.baseUrl}/ok`));
    } finally {
      hookBehavior = undefined;
    }
    const info = await request(() => fetch(`${server.baseUrl}/ok`));
    assert.equal(info.status, 200);
  });
});

describe("`createApp`: `hooks`を省略した場合", () => {
  it("ログを出力せずにリクエストを処理する", async () => {
    const lines: string[] = [];
    const logger = createLogger({
      level: "info",
      format: "json",
      write: (line) => {
        lines.push(line);
      },
    });
    const server = await listenTestServer(
      createApp(
        { "/ok": { GET: { handler: ok } } },
        {
          logger,
          db: createDb("postgres://localhost/unused", createTestLogger()),
          trustProxy: true,
          login: TEST_LOGIN_LIMITS,
          session: TEST_SESSION_LIMITS,
        },
      ),
    );
    const res = await fetch(`${server.baseUrl}/ok`, { headers: { connection: "close" } });
    assert.equal(res.status, 200);
    await res.text();
    // サーバーの停止は接続の切断まで待機するため、停止の時点ではレスポンスの送信後の処理が完了している。
    await server.close();
    assert.deepEqual(lines, []);
  });
});
