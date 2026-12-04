import assert from "node:assert/strict";
import { connect } from "node:net";
import { after, before, describe, it } from "node:test";
import { createDb } from "../../src/lib/db.ts";
import { CSRF_FIELD_NAME } from "../../src/web/_shared/csrf.ts";
import { DEFAULT_MAX_BODY_BYTES, formSlot } from "../../src/web/form.ts";
import { middleware, type Middleware, type RouteHandler, type RouteMap } from "../../src/web/routes.ts";
import { createTestLogger } from "./helpers/logger.ts";
import { startTestServer, type TestServer } from "./helpers/server.ts";

describe("createApp", () => {
  let server: TestServer;

  before(async () => {
    // DBを使用しないため繋がらないURLを使用する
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
    const socket = connect(port, "127.0.0.1", () => socket.write(request));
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

describe("createApp: Endpointの設定", () => {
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

  it("bodyを指定しない場合は、DEFAULT_MAX_BODY_BYTESを超えるリクエストボディに413を返す", async () => {
    assert.equal((await postForm(server, "/default", 100)).status, 200);
    assert.equal((await postForm(server, "/default", DEFAULT_MAX_BODY_BYTES)).status, 413);
  });

  it("body.maxBytesを超えるリクエストボディには413を返す", async () => {
    assert.equal((await postForm(server, "/small", 100)).status, 200);
    assert.equal((await postForm(server, "/small", 2000)).status, 413);
  });

  it("body.maxBytesを既定より大きくした場合は、既定の上限を超えるリクエストボディも受け取る", async () => {
    const accepted = await postForm(server, "/large", DEFAULT_MAX_BODY_BYTES);
    assert.equal(accepted.status, 200);
    assert.equal(await accepted.text(), String(DEFAULT_MAX_BODY_BYTES));
  });

  it("middleware()で付けたミドルウェア、Endpointのmiddleware、handlerの順に実行する", async () => {
    calls.length = 0;
    assert.equal((await fetch(`${server.baseUrl}/order`)).status, 200);
    assert.deepEqual(calls, ["group", "endpoint", "handler"]);
  });

  it("GETにbodyを指定した場合は、起動時に例外を投げる", async () => {
    await assert.rejects(
      startTestServer(db, { "/x": { GET: { body: {}, handler: ok } } }),
      /\/xのGETにbodyは指定できません/,
    );
  });

  it("body.maxBytesが正の整数でない場合は、起動時に例外を投げる", async () => {
    await Promise.all(
      [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY].map((maxBytes) =>
        assert.rejects(
          startTestServer(db, { "/x": { POST: { body: { maxBytes }, handler: ok } } }),
          /\/xのPOSTのbody\.maxBytesが正の整数ではありません/,
          String(maxBytes),
        ),
      ),
    );
  });
});

describe("createApp: リクエストボディを受け取り終える前の応答", () => {
  let server: TestServer;

  before(async () => {
    server = await startTestServer(createDb("postgres://localhost/unused", createTestLogger()), {
      "/post": { POST: { handler: ok } },
    });
  });

  after(async () => {
    await server.close();
  });

  it("リクエストボディを受け取り終える前に応答した場合は、接続を閉じる", async () => {
    const { port, host } = new URL(server.baseUrl);
    // リクエストボディをわざと送らず、受け取り終えていない状態を作る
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

  it("リクエストボディを受け取り終えてから応答した場合は、接続を閉じない", async () => {
    const res = await postForm(server, "/post", 100);
    assert.equal(res.status, 200);
    assert.notEqual(res.headers.get("connection"), "close");
  });
});
