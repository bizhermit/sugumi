import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import { runClientScript } from "./helpers/client.ts";

// テストはNode.js向けの型設定でコンパイルするため、`document`を使用するソースは直接`import`不可。
const PASSWORD_INPUT = new URL("../../public/components/form/password-input.js", import.meta.url).href;

function mockFetch(t: TestContext, respond: (url: string) => Response) {
  return t.mock.method(globalThis, "fetch", (url: string) => Promise.resolve(respond(url)));
}

describe("`password-input.js`から呼び出す`loadI18n`", () => {
  let labels: string[];
  let loaded = 0;

  // 同じURLは2回目から実行されないためURLを変更する。
  async function loadScript(): Promise<void> {
    loaded += 1;
    await import(`${PASSWORD_INPUT}?${loaded}`);
  }

  beforeEach(() => {
    labels = [];
    const password = {
      type: "password",
      form: null,
      closest: () => null,
      after: (button: { textContent: string }) => labels.push(button.textContent),
    };
    Reflect.set(globalThis, "document", {
      documentElement: { lang: "ja" },
      querySelector: () => ({ content: "v1" }),
      querySelectorAll: () => [password],
      createElement: () => ({ setAttribute: () => {}, addEventListener: () => {} }),
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, Symbol.for("app.i18n"));
  });

  it("addonなしの文言と指定したaddonの文言をページの言語とバージョンのURLで取得する", async (t) => {
    const fetched = mockFetch(t, (url) =>
      Response.json(url.includes(".form.") ? { "form.password.show": "表示" } : {}),
    );
    await loadScript();
    assert.deepEqual(
      fetched.mock.calls.map((call) => call.arguments[0]),
      ["/_assets/locales/ja.json?v=v1", "/_assets/locales/ja.form.json?v=v1"],
    );
    assert.deepEqual(labels, ["表示"]);
  });

  it("複数のスクリプトが同時に呼び出した場合は、同じ言語リソースの通信を1回に集約する", async (t) => {
    const fetched = mockFetch(t, () => Response.json({ "form.password.show": "表示" }));
    await Promise.all([loadScript(), loadScript()]);
    assert.equal(fetched.mock.callCount(), 2);
    assert.deepEqual(labels, ["表示", "表示"]);
  });

  it("取得済みの言語リソースは、後から呼び出された場合も通信しない", async (t) => {
    const fetched = mockFetch(t, () => Response.json({ "form.password.show": "表示" }));
    await loadScript();
    await loadScript();
    assert.equal(fetched.mock.callCount(), 2);
  });

  it("言語リソースが取得不可の場合は、警告を出力してキーをそのまま表示する", async (t) => {
    const warned = t.mock.method(console, "warn", () => {});
    mockFetch(t, (url) => (url.includes(".form.") ? new Response("Not Found", { status: 404 }) : Response.json({})));
    await loadScript();
    assert.deepEqual(labels, ["form.password.show"]);
    assert.equal(warned.mock.callCount(), 1);
  });

  it("取得に失敗した後で呼び出された場合は、失敗した言語リソースのみを再取得する", async (t) => {
    t.mock.method(console, "warn", () => {});
    const failed = mockFetch(t, (url) =>
      url.includes(".form.") ? new Response("Not Found", { status: 404 }) : Response.json({}),
    );
    await loadScript();
    failed.mock.restore();
    const fetched = mockFetch(t, () => Response.json({ "form.password.show": "表示" }));
    await loadScript();
    assert.deepEqual(
      fetched.mock.calls.map((call) => call.arguments[0]),
      ["/_assets/locales/ja.form.json?v=v1"],
    );
    assert.deepEqual(labels, ["form.password.show", "表示"]);
  });
});

function settled(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

describe("onI18nLoad", () => {
  const IMPORT = 'import { loadI18n, onI18nLoad } from "./src/web/_client/i18n.ts";';

  beforeEach(() => {
    Reflect.set(globalThis, "document", {
      documentElement: { lang: "ja" },
      querySelector: () => ({ content: "v1" }),
    });
  });

  afterEach(() => {
    Reflect.deleteProperty(globalThis, "document");
    Reflect.deleteProperty(globalThis, Symbol.for("app.i18n"));
  });

  it("取得を待機せずに終了し、取得が完了した後に`run`を呼び出す", async (t) => {
    mockFetch(t, (url) => Response.json(url.includes(".form.") ? { "form.password.show": "表示" } : {}));
    const { calls } = await runClientScript(`
      ${IMPORT}
      export const calls: string[] = [];
      onI18nLoad(["form"], ({ t }) => {
        calls.push(t("form.password.show"));
      });
      calls.push("呼び出し元の終わり");
    `);
    await settled();
    assert.deepEqual(calls, ["呼び出し元の終わり", "表示"]);
  });

  it("文言が取得済みの場合も、呼び出し元の処理が終了した後に`run`を呼び出す", async (t) => {
    mockFetch(t, () => Response.json({ "form.password.show": "表示" }));
    const { calls } = await runClientScript(`
      ${IMPORT}
      await loadI18n("form");
      export const calls: string[] = [];
      onI18nLoad(["form"], ({ t }) => {
        calls.push(t("form.password.show"));
      });
      calls.push("呼び出し元の終わり");
    `);
    await settled();
    assert.deepEqual(calls, ["呼び出し元の終わり", "表示"]);
  });

  it("言語リソースが取得不可の場合も`run`を呼び出す", async (t) => {
    t.mock.method(console, "warn", () => {});
    mockFetch(t, () => new Response("Not Found", { status: 404 }));
    const { calls } = await runClientScript(`
      ${IMPORT}
      export const calls: string[] = [];
      onI18nLoad(["form"], ({ t }) => {
        calls.push(t("form.password.show"));
      });
    `);
    await settled();
    assert.deepEqual(calls, ["form.password.show"]);
  });
});
