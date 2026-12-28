import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createAccount } from "../../../src/features/auth/accounts.ts";
import {
  clearSessionCookie,
  createSession,
  deleteSession,
  findSession,
  sessionCookie,
} from "../../../src/features/auth/session.ts";
import type { DataBase } from "../../../src/lib/db.ts";
import { deleteAccounts, prepareTestDb } from "../helpers/db.ts";
import { TEST_SESSION_LIMITS } from "../helpers/limits.ts";
import { DEFAULT_RETURN_PATH } from "../../../src/features/auth/_shared/login.ts";

const PREFIX = "test-session-";
const MINUTE_MS = 60 * 1000;

function requestWithSession(token: string): Request {
  return new Request(`http://localhost${DEFAULT_RETURN_PATH}`, { headers: { cookie: `__Host-session=${token}` } });
}

describe("session", () => {
  let db: DataBase;
  let accountId: number;

  before(async () => {
    db = prepareTestDb();
    await deleteAccounts(db, PREFIX);
    accountId = await createAccount(db, `${PREFIX}user1`, "テストユーザー１", "correct-pass");
  });

  after(async () => {
    await deleteAccounts(db, PREFIX);
    await db.end();
  });

  /**
   * このアカウントのセッションを全て削除してから1つ作成する。時刻はDBの行を直接更新して設定する。
   */
  async function createSessionAt(minutesAgo: { created?: number; lastAccess?: number }): Promise<string> {
    await db.query("DELETE FROM sessions WHERE account_id = $1", [accountId]);
    const { token } = await createSession(db, TEST_SESSION_LIMITS, accountId);
    const now = Date.now();
    await db.query(
      "UPDATE sessions SET created_at = coalesce($2, created_at), last_access_at = coalesce($3, last_access_at) WHERE account_id = $1",
      [
        accountId,
        minutesAgo.created == null ? null : new Date(now - minutesAgo.created * MINUTE_MS),
        minutesAgo.lastAccess == null ? null : new Date(now - minutesAgo.lastAccess * MINUTE_MS),
      ],
    );
    return token;
  }

  async function sessionRows(): Promise<{ last_access_at: Date }[]> {
    const { rows } = await db.query<{ last_access_at: Date }>(
      "SELECT last_access_at FROM sessions WHERE account_id = $1",
      [accountId],
    );
    return rows;
  }

  it("作成したセッションをCookieから取得可能", async () => {
    const { token, logId } = await createSession(db, TEST_SESSION_LIMITS, accountId);
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    const session = await findSession(db, TEST_SESSION_LIMITS, requestWithSession(token));
    assert.ok(session != null);
    assert.equal(session.token, token);
    assert.equal(session.logId, logId);
    assert.deepEqual(session.account, {
      id: accountId,
      username: `${PREFIX}user1`,
      displayName: "テストユーザー１",
    });
  });

  it("Cookieがない、または形式が不正な場合は`undefined`", async () => {
    assert.equal(
      await findSession(db, TEST_SESSION_LIMITS, new Request(`http://localhost${DEFAULT_RETURN_PATH}`)),
      undefined,
    );
    assert.equal(await findSession(db, TEST_SESSION_LIMITS, requestWithSession("x".repeat(43))), undefined);
    assert.equal(await findSession(db, TEST_SESSION_LIMITS, requestWithSession("short")), undefined);
  });

  it("削除したセッションは取得不可", async () => {
    const { token } = await createSession(db, TEST_SESSION_LIMITS, accountId);
    await deleteSession(db, token);
    assert.equal(await findSession(db, TEST_SESSION_LIMITS, requestWithSession(token)), undefined);
  });

  it("無操作30分で失効し、行も削除される", async () => {
    const token = await createSessionAt({ lastAccess: 31 });
    assert.equal(await findSession(db, TEST_SESSION_LIMITS, requestWithSession(token)), undefined);
    assert.equal((await sessionRows()).length, 0);
  });

  it("作成から12時間で失効する", async () => {
    const token = await createSessionAt({ created: 12 * 60 + 1 });
    assert.equal(await findSession(db, TEST_SESSION_LIMITS, requestWithSession(token)), undefined);
  });

  it("最終アクセス時刻は、1分以上経過した場合のみ更新する", async () => {
    const token = await createSessionAt({ lastAccess: 2 });
    const touchedBefore = (await sessionRows())[0]?.last_access_at;
    assert.ok(touchedBefore != null);
    assert.ok(await findSession(db, TEST_SESSION_LIMITS, requestWithSession(token)));
    const touchedAfter = (await sessionRows())[0]?.last_access_at;
    assert.ok(touchedAfter != null);
    assert.ok(touchedAfter.getTime() > touchedBefore.getTime());
    assert.ok(await findSession(db, TEST_SESSION_LIMITS, requestWithSession(token)));
    assert.equal((await sessionRows())[0]?.last_access_at.getTime(), touchedAfter.getTime());
  });

  it("セッションを作成するときに、失効したセッションの行を一括で削除する", async () => {
    await createSessionAt({ lastAccess: 31 });
    await createSession(db, TEST_SESSION_LIMITS, accountId);
    assert.equal((await sessionRows()).length, 1);
  });

  it("Cookieの属性", () => {
    assert.equal(sessionCookie("abc"), "__Host-session=abc; Path=/; Secure; HttpOnly; SameSite=Lax");
    assert.equal(clearSessionCookie(), "__Host-session=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0");
  });
});
