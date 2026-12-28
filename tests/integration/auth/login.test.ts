import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { password, username } from "../../../src/features/auth/_shared/account.ts";
import { createAccount } from "../../../src/features/auth/accounts.ts";
import { sessionSlot, type Session } from "../../../src/features/auth/session.ts";
import type { DataBase } from "../../../src/lib/db.ts";
import type { RequestEndInfo } from "../../../src/web/app.ts";
import { deleteAccounts, deleteAddressFailures, prepareTestDb } from "../helpers/db.ts";
import { startTestServer, type TestServer } from "../helpers/server.ts";
import { createWaiter } from "../helpers/wait.ts";
import { DEFAULT_RETURN_PATH } from "../../../src/features/auth/_shared/login.ts";

const PREFIX = "test-login-";
const USERNAME = `${PREFIX}user1`;
const LENGTH_CHECK_USERNAME = `${PREFIX}user2`;
const LENGTH_CHECK_ADDRESS = "203.0.113.2";
const PASSWORD = "correct-pass";
const ADDRESS = "203.0.113.1"; // 接続元ごとの制限に他のテストの失敗が混入しないように、このファイル専用の接続元に固定する。

function cookieValue(res: Response, name: string): string | undefined {
  const prefix = `__Host-${name}=`;
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith(prefix));
  return cookie?.slice(prefix.length).split(";")[0];
}

describe("login", () => {
  const endedRequests: RequestEndInfo[] = [];
  const waiter = createWaiter();
  let sentCount = 0;
  let db: DataBase;
  let server: TestServer;

  before(async () => {
    db = prepareTestDb();
    await deleteAccounts(db, PREFIX);
    await deleteAddressFailures(db, ADDRESS);
    await deleteAddressFailures(db, LENGTH_CHECK_ADDRESS);
    await createAccount(db, USERNAME, "テストユーザー１", PASSWORD);
    await createAccount(db, LENGTH_CHECK_USERNAME, "テストユーザー２", PASSWORD);
    server = await startTestServer(db, undefined, undefined, {
      onRequestEnd: (info) => {
        endedRequests.push(info);
        waiter.notify();
      },
    });
  });

  after(async () => {
    await server.close();
    await deleteAccounts(db, PREFIX);
    await db.end();
  });

  async function getCsrfToken(): Promise<string> {
    const res = await fetch(`${server.baseUrl}/login`);
    const token = cookieValue(res, "csrf");
    assert.ok(token != null);
    return token;
  }

  function post(
    path: string,
    cookies: Record<string, string>,
    fields: Record<string, string>,
    address: string = ADDRESS,
  ): Promise<Response> {
    return fetch(`${server.baseUrl}${path}`, {
      method: "POST",
      redirect: "manual",
      headers: {
        "sec-fetch-site": "same-origin",
        "x-forwarded-for": address,
        cookie: Object.entries(cookies)
          .map(([name, value]) => `__Host-${name}=${value}`)
          .join("; "),
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(fields).toString(),
    });
  }

  function get(path: string, cookies: Record<string, string> = {}): Promise<Response> {
    return fetch(`${server.baseUrl}${path}`, {
      redirect: "manual",
      headers: {
        cookie: Object.entries(cookies)
          .map(([name, value]) => `__Host-${name}=${value}`)
          .join("; "),
      },
    });
  }

  async function login(): Promise<{ session: string; csrf: string }> {
    const csrf = await getCsrfToken();
    const res = await post("/login", { csrf }, { _csrf: csrf, username: USERNAME, password: PASSWORD });
    assert.equal(res.status, 303);
    const session = cookieValue(res, "session");
    const newCsrf = cookieValue(res, "csrf");
    assert.ok(session != null);
    assert.ok(newCsrf != null);
    return { session, csrf: newCsrf };
  }

  it("パスワードが一致しない場合は401で応答し、ログイン画面を表示する", async () => {
    const csrf = await getCsrfToken();
    const res = await post("/login", { csrf }, { _csrf: csrf, username: USERNAME, password: "wrong-pass" });
    assert.equal(res.status, 401);
    const html = await res.text();
    assert.match(html, /ユーザー名またはパスワードが違います。/);
    assert.match(html, new RegExp(`value="${USERNAME}"`));
    assert.equal(cookieValue(res, "session"), undefined);
  });

  for (const [label, fields] of [
    ["ユーザー名が空の", { username: "", password: PASSWORD }],
    ["ユーザー名が最大文字数を超過する", { username: "u".repeat(username.options.maxLength + 1), password: PASSWORD }],
    ["パスワードが空の", { username: USERNAME, password: "" }],
    ["パスワードが最大文字数を超過する", { username: USERNAME, password: "p".repeat(password.options.maxLength + 1) }],
  ] as const) {
    it(`${label}場合は400で応答し、文言付きでログイン画面を表示する`, async () => {
      const csrf = await getCsrfToken();
      const res = await post("/login", { csrf }, { _csrf: csrf, ...fields, to: "/settings" });
      assert.equal(res.status, 400);
      const html = await res.text();
      assert.match(html, /class="_form-message" data-type="error"/);
      assert.match(html, /name="to" value="\/settings"/);
      assert.equal(cookieValue(res, "session"), undefined);
    });
  }

  it("書記素で上限以内かつ`length`で上限を超過するパスワードには、500ではなく401で応答する", async () => {
    const csrf = await getCsrfToken();
    const res = await post(
      "/login",
      { csrf },
      { _csrf: csrf, username: LENGTH_CHECK_USERNAME, password: "👨‍👩‍👧‍👦".repeat(password.options.maxLength) },
      LENGTH_CHECK_ADDRESS,
    );
    assert.equal(res.status, 401);
  });

  it("アカウントが存在しない場合は401で応答し、ログイン画面を表示する", async () => {
    const csrf = await getCsrfToken();
    const res = await post("/login", { csrf }, { _csrf: csrf, username: `${PREFIX}nobody`, password: PASSWORD });
    assert.equal(res.status, 401);
  });

  it(`ログインに成功した場合はセッションCookieを発行し、CSRFトークンを再発行して\`${DEFAULT_RETURN_PATH}\`へ画面遷移する`, async () => {
    const csrf = await getCsrfToken();
    const res = await post("/login", { csrf }, { _csrf: csrf, username: USERNAME, password: PASSWORD });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), DEFAULT_RETURN_PATH);
    assert.match(cookieValue(res, "session") ?? "", /^[A-Za-z0-9_-]{43}$/);
    const newCsrf = cookieValue(res, "csrf");
    assert.ok(newCsrf != null);
    assert.notEqual(newCsrf, csrf);
    assert.match(cookieValue(res, "device") ?? "", /^[A-Za-z0-9_-]{43}$/);
  });

  it("記録済みの端末からログインした場合は、同じ端末トークンを送信する", async () => {
    const csrf = await getCsrfToken();
    const first = await post("/login", { csrf }, { _csrf: csrf, username: USERNAME, password: PASSWORD });
    const device = cookieValue(first, "device");
    assert.ok(device != null);
    const csrf2 = cookieValue(first, "csrf") ?? csrf;
    const second = await post(
      "/login",
      { csrf: csrf2, device },
      { _csrf: csrf2, username: USERNAME, password: PASSWORD },
    );
    assert.equal(second.status, 303);
    assert.equal(cookieValue(second, "device"), device);
  });

  it("ログイン前のセッションは、ログイン時に削除する", async () => {
    const first = await login();
    const res = await post(
      "/login",
      { csrf: first.csrf, session: first.session },
      { _csrf: first.csrf, username: USERNAME, password: PASSWORD },
    );
    assert.equal(res.status, 303);
    assert.equal((await get(DEFAULT_RETURN_PATH, { session: first.session })).status, 303);
  });

  it(`未ログイン中に\`${DEFAULT_RETURN_PATH}\`へアクセスした場合は、\`/login\`へ画面遷移する`, async () => {
    const res = await get(DEFAULT_RETURN_PATH);
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "/login");
  });

  it(`ログイン中は\`${DEFAULT_RETURN_PATH}\`を表示可能`, async () => {
    const { session } = await login();
    const res = await get(DEFAULT_RETURN_PATH, { session });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /action="\/logout"/);
  });

  it("未ログイン中にアクセスした画面のURLを`to`に指定して、`/login`へ画面遷移する", async () => {
    const res = await get("/settings?hoge=1&fuga=2");
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "/login?to=%2Fsettings%3Fhoge%3D1%26fuga%3D2");
  });

  it("ログイン画面は`to`を隠し項目に設定し、ログイン後にそこへ画面遷移する", async () => {
    const res = await get("/login?to=%2Fsettings%3Fhoge%3D1%26fuga%3D2");
    assert.equal(res.status, 200);
    assert.match(await res.text(), /<input type="hidden" name="to" value="\/settings\?hoge=1&amp;fuga=2">/);
    const csrf = cookieValue(res, "csrf");
    assert.ok(csrf != null);
    const loginRes = await post(
      "/login",
      { csrf },
      { _csrf: csrf, username: USERNAME, password: PASSWORD, to: "/settings?hoge=1&fuga=2" },
    );
    assert.equal(loginRes.status, 303);
    assert.equal(loginRes.headers.get("location"), "/settings?hoge=1&fuga=2");
  });

  it("ログインに失敗した場合も`to`を保持する", async () => {
    const csrf = await getCsrfToken();
    const res = await post(
      "/login",
      { csrf },
      { _csrf: csrf, username: USERNAME, password: "wrong-pass", to: "/settings" },
    );
    assert.equal(res.status, 401);
    assert.match(await res.text(), /name="to" value="\/settings"/);
  });

  for (const to of [
    "https://evil.example/",
    "//evil.example/",
    "/\\evil.example/",
    "/..//evil.example/",
    "/.//evil.example/",
    "/%2e%2e//evil.example/",
    "settings",
    "",
  ]) {
    it(`アプリ内のパスでない\`to\`は、無視して\`${DEFAULT_RETURN_PATH}\`へ画面遷移する: ${JSON.stringify(to)}`, async () => {
      const page = await get(`/login?${new URLSearchParams({ to }).toString()}`);
      assert.doesNotMatch(await page.text(), /name="to"/);
      const csrf = await getCsrfToken();
      const res = await post("/login", { csrf }, { _csrf: csrf, username: USERNAME, password: PASSWORD, to });
      assert.equal(res.status, 303);
      assert.equal(res.headers.get("location"), DEFAULT_RETURN_PATH);
    });
  }

  it("未ログインのPOSTには403で応答する", async () => {
    const csrf = await getCsrfToken();
    assert.equal((await post("/logout", { csrf }, { _csrf: csrf })).status, 403);
  });

  it("ログアウトした場合は、セッションとCookieを削除する", async () => {
    const { session, csrf } = await login();
    const res = await post("/logout", { session, csrf }, { _csrf: csrf });
    assert.equal(res.status, 303);
    assert.equal(res.headers.get("location"), "/login");
    assert.equal(cookieValue(res, "session"), "");
    assert.equal((await get(DEFAULT_RETURN_PATH, { session })).status, 303);
  });

  /**
   * `send`が送信したリクエストの終了時の、`sessionSlot`の値を返却する。
   *
   * @param send リクエストを送信する関数。
   *   引数のキーをクエリに付与して送信する。他のリクエストと区別するために使用する。
   */
  async function sessionSlotOf(send: (key: string) => Promise<Response>): Promise<Session | undefined> {
    sentCount += 1;
    const key = `sent${sentCount}`;
    await send(key);
    // フックはレスポンスの送信が完了してから呼び出されるため、レスポンスを受信した時点では呼び出されていないことがある。
    const info = await waiter.waitFor(() =>
      endedRequests.find(
        ({ requestFields }) => Array.isArray(requestFields["query"]) && requestFields["query"].includes(key),
      ),
    );
    return info.findSlotValue(sessionSlot);
  }

  it("ログインに成功したリクエストでは、作成したセッションを`sessionSlot`に設定しない", async () => {
    const csrf = await getCsrfToken();
    const session = await sessionSlotOf(async (key) => {
      const res = await post(`/login?${key}`, { csrf }, { _csrf: csrf, username: USERNAME, password: PASSWORD });
      assert.equal(res.status, 303);
      return res;
    });
    assert.equal(session, undefined);
  });

  it("ログイン中に再度ログインしたリクエストでは、`sessionSlot`のログイン前のセッションを変更しない", async () => {
    const first = await login();
    let created: string | undefined;
    const session = await sessionSlotOf(async (key) => {
      const res = await post(
        `/login?${key}`,
        { csrf: first.csrf, session: first.session },
        { _csrf: first.csrf, username: USERNAME, password: PASSWORD },
      );
      assert.equal(res.status, 303);
      created = cookieValue(res, "session");
      return res;
    });
    assert.equal(session?.token, first.session);
    assert.notEqual(created, first.session);
  });
});
