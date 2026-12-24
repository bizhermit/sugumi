import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createDb } from "../../src/lib/db.ts";
import { resolveI18n } from "../../src/web/i18n.ts";
import { I18N_VERSION_META_NAME, i18nUrl } from "../../src/web/_shared/i18n.ts";
import { createTestLogger } from "./helpers/logger.ts";
import { startTestServer, type TestServer } from "./helpers/server.ts";

describe("i18n", () => {
  let server: TestServer;

  before(async () => {
    // DBを使用しないため、接続不可のURLを使用する。
    server = await startTestServer(createDb("postgres://localhost/unused", createTestLogger()));
  });

  after(async () => {
    await server.close();
  });

  async function loginPage(headers: Record<string, string>): Promise<string> {
    const res = await fetch(`${server.baseUrl}/login`, { headers });
    assert.equal(res.status, 200);
    return await res.text();
  }

  it("言語の指定がない場合は、既定の言語で表示する", async () => {
    const html = await loginPage({});
    assert.match(html, /<html lang="ja"/);
    assert.match(html, /<h1>ログイン<\/h1>/);
  });

  it("Accept-Languageの言語で表示する", async () => {
    const html = await loginPage({ "accept-language": "en-US,en;q=0.9,ja;q=0.8" });
    assert.match(html, /<html lang="en"/);
    assert.match(html, /<h1>Log in<\/h1>/);
  });

  it("CookieをAccept-Languageより優先する", async () => {
    const html = await loginPage({ "accept-language": "en", cookie: "__Host-lang=ja" });
    assert.match(html, /<html lang="ja"/);
  });

  it("対応していない言語のCookieは無視する", async () => {
    const html = await loginPage({ "accept-language": "en", cookie: "__Host-lang=fr" });
    assert.match(html, /<html lang="en"/);
  });

  async function i18nVersion(): Promise<string> {
    const html = await loginPage({});
    const [, version] = new RegExp(`<meta name="${I18N_VERSION_META_NAME}" content="(\\w+)"`).exec(html) ?? [];
    assert.ok(version != null);
    return version;
  }

  it("ページに出力したバージョンのURLでどの言語リソースもキャッシュ可能な形で配信する", async () => {
    const version = await i18nVersion();
    const bodies = await Promise.all(
      [undefined, "auth" as const, "form" as const].map(async (addon) => {
        const res = await fetch(`${server.baseUrl}${i18nUrl("en", addon, version)}`);
        assert.equal(res.status, 200);
        assert.equal(res.headers.get("content-type"), "application/json; charset=utf-8");
        assert.match(res.headers.get("cache-control") ?? "", /immutable/);
        return await res.text();
      }),
    );
    assert.match(bodies[0] ?? "", /"string\.required":"\{\{label\}\} is required"/);
    assert.match(bodies[1] ?? "", /"auth\.login\.title":"Log in"/);
    assert.match(bodies[2] ?? "", /"form\.password\.show":/);
  });

  it("バージョンが一致しないURLの言語リソースは、毎回サーバーに確認させる", async () => {
    const res = await fetch(`${server.baseUrl}${i18nUrl("en", "form", "0000000000000000")}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-cache");
  });

  it("サーバーはレイアウトに関係なく、全てのaddonの文言を取得可能", () => {
    const { t } = resolveI18n(new Request("http://localhost/", { headers: { "accept-language": "en" } }));
    assert.equal(t("auth.login.title"), "Log in");
    assert.equal(t("form.password.show"), "Show password");
    assert.equal(t("user.nav.home"), "Home");
  });
});
