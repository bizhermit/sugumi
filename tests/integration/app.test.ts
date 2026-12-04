import assert from "node:assert/strict";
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

describe("createApp: Endpointの設定", () => {
  const CSRF_TOKEN = "a".repeat(43);
  const db = createDb("postgres://localhost/unused", createTestLogger());
  const calls: string[] = [];

  function record(name: string): Middleware {
    return (_req, next) => {
      calls.push(name);
      return next();
    };
  }

  const routes: RouteMap = middleware([record("group")], {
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

  function post(path: string, length: number): Promise<Response> {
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

  it("body.maxBytesを超えるリクエストボディは413にする", async () => {
    assert.equal((await post("/small", 100)).status, 200);
    assert.equal((await post("/small", 2000)).status, 413);
  });

  it("body.maxBytesを広げると既定の上限を超えるリクエストボディも受け取る", async () => {
    const accepted = await post("/large", DEFAULT_MAX_BODY_BYTES);
    assert.equal(accepted.status, 200);
    assert.equal(await accepted.text(), String(DEFAULT_MAX_BODY_BYTES));
  });

  it("middleware()で付けたもの、Endpointのmiddleware、handlerの順に実行する", async () => {
    calls.length = 0;
    assert.equal((await fetch(`${server.baseUrl}/order`)).status, 200);
    assert.deepEqual(calls, ["group", "endpoint", "handler"]);
  });

  it("GETにbodyを指定すると起動時に例外を投げる", async () => {
    await assert.rejects(
      startTestServer(db, { "/x": { GET: { body: {}, handler: ok } } }),
      /\/xのGETにbodyは指定できません/,
    );
  });

  it("body.maxBytesが正の整数でなければ起動時に例外を投げる", async () => {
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
