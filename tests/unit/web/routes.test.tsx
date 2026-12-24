import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Page, page, type Layout } from "../../../src/web/page.ts";
import { layout, middleware, type Middleware, type RouteHandler } from "../../../src/web/routes.ts";

const handler: RouteHandler = () => new Response("OK");
const outer: Middleware = (_req, next) => next();
const inner: Middleware = (_req, next) => next();
const own: Middleware = (_req, next) => next();

describe("middleware", () => {
  it("指定したミドルウェアを各`Endpoint`の`middleware`の先頭に追加する", () => {
    const routes = middleware([outer], {
      "/": { GET: { handler }, POST: { middleware: [own], handler } },
    });
    assert.deepEqual(routes["/"]?.GET?.middleware, [outer]);
    assert.deepEqual(routes["/"]?.POST?.middleware, [outer, own]);
  });

  it("`middleware()`を入れ子にした場合は、外側で指定したミドルウェアを先頭に追加する", () => {
    const routes = middleware([outer], middleware([inner], { "/": { GET: { middleware: [own], handler } } }));
    assert.deepEqual(routes["/"]?.GET?.middleware, [outer, inner, own]);
  });

  it("`Endpoint`の`body`と`handler`は変更しない", () => {
    const routes = middleware([outer], { "/": { POST: { body: { maxBytes: 10 }, handler } } });
    assert.deepEqual(routes["/"]?.POST?.body, { maxBytes: 10 });
    assert.equal(routes["/"]?.POST?.handler, handler);
  });
});

describe("layout", () => {
  const def: Layout = { title: "レイアウト" };
  const req = new Request("http://localhost/");

  it("`handler`が返却した`Page`にレイアウトを適用し、`Endpoint`の`body`と`middleware`は変更しない", async () => {
    const routes = layout(def, {
      "/": {
        POST: { body: { maxBytes: 10 }, middleware: [own], handler: () => page({ slots: { main: <main></main> } }) },
      },
    });
    const endpoint = routes["/"]?.POST;
    assert.deepEqual(endpoint?.body, { maxBytes: 10 });
    assert.deepEqual(endpoint?.middleware, [own]);
    const returned = await endpoint?.handler(req);
    assert.ok(returned instanceof Page);
    assert.deepEqual(returned.layouts, [def]);
  });

  it("`handler`が返却した`Response`は、そのまま返却する", async () => {
    const response = new Response("OK");
    const routes = layout(def, { "/": { GET: { handler: () => response } } });
    assert.equal(await routes["/"]?.GET?.handler(req), response);
  });
});
