import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createAccount } from "../../../src/features/auth/accounts.ts";
import { loadSession } from "../../../src/features/auth/middleware.ts";
import { createSession, sessionSlot } from "../../../src/features/auth/session.ts";
import type { DataBase } from "../../../src/lib/db.ts";
import { appSlot } from "../../../src/web/context.ts";
import { deleteAccounts, prepareTestDb } from "../helpers/db.ts";
import { TEST_LOGIN_LIMITS, TEST_SESSION_LIMITS } from "../helpers/limits.ts";
import { createTestLogger } from "../helpers/logger.ts";

const PREFIX = "test-middleware-";
const USERNAME = `${PREFIX}user1`;
const DISPLAY_NAME = "テストユーザー１";

describe("loadSession", () => {
  let db: DataBase;
  let accountId: number;

  before(async () => {
    db = prepareTestDb();
    await deleteAccounts(db, PREFIX);
    accountId = await createAccount(db, USERNAME, DISPLAY_NAME, "correct-pass");
  });

  after(async () => {
    await deleteAccounts(db, PREFIX);
    await db.end();
  });

  async function run(cookie?: string): Promise<{ request: Request; response: Response }> {
    const request = new Request("http://localhost/", cookie == null ? {} : { headers: { cookie } });
    appSlot.set(request, {
      logger: createTestLogger(),
      db,
      trustProxy: true,
      login: TEST_LOGIN_LIMITS,
      session: TEST_SESSION_LIMITS,
    });
    const response = await loadSession(request, () => Promise.resolve(new Response("next")));
    return { request, response };
  }

  it("セッションがあるリクエストでは、`sessionSlot`にセッションを設定して処理を継続する", async () => {
    const { token, logId } = await createSession(db, TEST_SESSION_LIMITS, accountId);
    const { request, response } = await run(`__Host-session=${token}`);
    assert.deepEqual(sessionSlot.find(request), {
      token,
      logId,
      account: { id: accountId, username: USERNAME, displayName: DISPLAY_NAME },
    });
    assert.equal(await response.text(), "next");
  });

  it("セッションがないリクエストでは、`sessionSlot`を設定せずに処理を継続する", async () => {
    await Promise.all(
      [
        { name: "Cookieなし", cookie: undefined },
        { name: "セッションがないトークン", cookie: `__Host-session=${"x".repeat(43)}` },
      ].map(async ({ name, cookie }) => {
        const { request, response } = await run(cookie);
        assert.equal(sessionSlot.find(request), undefined, name);
        assert.equal(await response.text(), "next", name);
      }),
    );
  });
});
