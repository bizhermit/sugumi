import { createHash, randomBytes } from "node:crypto";
import type { SessionLimits } from "../../lib/config.ts";
import type { DataBase } from "../../lib/db.ts";
import type { LogFields } from "../../lib/logger.ts";
import { clearHostCookie, hostCookie, readCookie } from "../../web/cookie.ts";
import { slot } from "../../web/slot.ts";
import type { LoginAccount } from "./login-account.ts";

const COOKIE_NAME = "session";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/; // 32バイトのbase64url
// リクエストの度にDBを更新しないよう、最後のアクセスの時刻は前の更新からこの時間が経過した場合のみ更新する。
const TOUCH_INTERVAL_MS = 60 * 1000;

export type Session = {
  readonly token: string; // Cookieに設定するトークン。ログやDBに記録してはならない。
  readonly logId: string; // ログの上でセッションを示すID。トークンと無関係にDBが生成するため、ログに記録してよい。
  readonly account: LoginAccount;
};

/**
 * リクエストのセッション。リクエストの処理で作成したセッションは設定しない。
 */
export const sessionSlot = slot<Session>("session");

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

function isExpired(limits: SessionLimits, row: SessionRow, now: number): boolean {
  return (
    now - row.last_access_at.getTime() >= limits.idleTimeoutMs ||
    now - row.created_at.getTime() >= limits.absoluteTimeoutMs
  );
}

type SessionRow = {
  readonly log_id: string;
  readonly created_at: Date;
  readonly last_access_at: Date;
  readonly id: number;
  readonly username: string;
  readonly display_name: string;
};

const SELECT_SESSION_SQL = `
SELECT
  sessions.log_id
, sessions.created_at
, sessions.last_access_at
, accounts.id
, accounts.username
, accounts.display_name
FROM
  sessions
  JOIN accounts
    ON accounts.id = sessions.account_id
WHERE
  sessions.token_hash = $1
`;

const DELETE_SESSION_BY_TOKEN_HASH_SQL = `
DELETE FROM sessions
WHERE
  token_hash = $1
`;

const UPDATE_SESSION_EXPIRED_SQL = `
UPDATE
  sessions
SET
  last_access_at = $1
WHERE
  token_hash = $2
`;

/**
 * リクエストのCookieからセッションを取得する。
 * セッションは最後のアクセスから`limits.idleTimeoutMs`か、作成から`limits.absoluteTimeoutMs`が経過した場合に失効する。失効している場合は削除する。
 * 最後のアクセスの時刻は、前の更新から1分以上経過した場合のみ更新する。
 *
 * @returns セッション。
 *   Cookieがないか、セッションがないか、失効している場合は`undefined`。
 */
export async function findSession(db: DataBase, limits: SessionLimits, req: Request): Promise<Session | undefined> {
  const token = readCookie(req, COOKIE_NAME);
  if (token == null || !TOKEN_PATTERN.test(token)) return undefined;
  const tokenHash = hashToken(token);
  const { rows } = await db.query<SessionRow>(SELECT_SESSION_SQL, [tokenHash]);
  const row = rows[0];
  if (row == null) return undefined;
  const now = Date.now();
  if (isExpired(limits, row, now)) {
    await db.query(DELETE_SESSION_BY_TOKEN_HASH_SQL, [tokenHash]);
    return undefined;
  }
  if (now - row.last_access_at.getTime() >= TOUCH_INTERVAL_MS) {
    await db.query(UPDATE_SESSION_EXPIRED_SQL, [new Date(now), tokenHash]);
  }
  return {
    token,
    logId: row.log_id,
    account: { id: row.id, username: row.username, displayName: row.display_name },
  };
}

const DELETE_EXPIRED_SESSIONS_SQL = `
DELETE FROM sessions
WHERE
     last_access_at <= $1
  OR created_at <= $2
`;

const INSERT_SESSION_SQL = `
INSERT INTO sessions (
  token_hash
, account_id
, created_at
, last_access_at
) VALUES ($1, $2, $3, $3)
RETURNING
  log_id
`;

/**
 * セッションを作成する。併せて失効したセッションを全てのアカウントから削除する。
 *
 * @returns 作成したセッションの値。
 *   - `token`: `sessionCookie()`でブラウザに保持させるトークン
 *   - `logId`: ログの上でセッションを示すID
 *
 *   DBにはトークンのハッシュのみを保存するため、`token`は後から取得不可。
 */
export async function createSession(
  db: DataBase,
  limits: SessionLimits,
  accountId: number,
): Promise<Pick<Session, "token" | "logId">> {
  const now = new Date();
  await db.query(DELETE_EXPIRED_SESSIONS_SQL, [
    new Date(now.getTime() - limits.idleTimeoutMs),
    new Date(now.getTime() - limits.absoluteTimeoutMs),
  ]);
  const token = randomBytes(32).toString("base64url");
  const { rows } = await db.query<Pick<SessionRow, "log_id">>(INSERT_SESSION_SQL, [hashToken(token), accountId, now]);
  const row = rows[0];
  if (row == null) {
    throw new Error("作成したセッションの行を取得できません。");
  }
  return { token, logId: row.log_id };
}

/**
 * `token`のセッションを削除する。ない場合は何もしない。
 */
export async function deleteSession(db: DataBase, token: string): Promise<void> {
  await db.query(DELETE_SESSION_BY_TOKEN_HASH_SQL, [hashToken(token)]);
}

const DELETE_SESSION_BY_EXPIRED_ACCOUNT_SQL = `
DELETE FROM
  sessions
WHERE
      account_id = $1
  AND token_hash <> $2
`;
/**
 * アカウントのセッションの内`keepToken`のもの以外を全て削除する。
 */
export async function deleteOtherSessions(db: DataBase, accountId: number, keepToken: string): Promise<void> {
  await db.query(DELETE_SESSION_BY_EXPIRED_ACCOUNT_SQL, [accountId, hashToken(keepToken)]);
}

/**
 * セッションを示すログのフィールドを生成する。
 *
 * @returns ログのフィールド。
 *   - `sessionLogId`: セッションの`logId`
 *   - `sessionAccountId`: セッションのアカウントのID
 *
 *   `session`が`undefined`の場合は、フィールドのないオブジェクト。
 */
export function sessionLogFields(session: Session | undefined): LogFields {
  if (session == null) return {};
  return { sessionLogId: session.logId, sessionAccountId: session.account.id };
}

/**
 * セッションのCookieが送信されている場合は`true`を返却する。値が有効かどうかは検証しない。
 */
export function hasSessionCookie(req: Request): boolean {
  return readCookie(req, COOKIE_NAME) != null;
}

/**
 * セッションのトークンをブラウザに保持させるSet-Cookieヘッダーの値を生成する。有効期間を指定しないため、ブラウザを閉じた場合は削除される。
 */
export function sessionCookie(token: string): string {
  return hostCookie(COOKIE_NAME, token);
}

/**
 * セッションのCookieをブラウザから削除するSet-Cookieヘッダーの値を生成する。
 */
export function clearSessionCookie(): string {
  return clearHostCookie(COOKIE_NAME);
}
