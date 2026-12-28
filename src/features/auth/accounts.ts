import { randomBytes } from "node:crypto";
import type { LoginLimits } from "../../lib/config.ts";
import { transaction, type DataBase } from "../../lib/db.ts";
import type { LoginAccount } from "./login-account.ts";
import { graphemeLength } from "../../lib/_shared/string.ts";
import { password as passwordField } from "./_shared/account.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { recordDeviceLogin, reserveDeviceAttempt, sweepDevices, type DeviceLogin } from "./login-devices.ts";
import { refundAddressAttempt, reserveAddressAttempt, sweepAddressFailures } from "./login-throttle.ts";

export type AuthInput = {
  readonly username: string;
  readonly password: string;
  readonly remoteAddress: string | undefined; // `undefined`の場合は、接続元ごとの制限はしない。
  readonly deviceToken: string | undefined;
  readonly userAgent: string;
};

export type AuthResult =
  | {
      readonly status: "ok";
      readonly account: LoginAccount;
      readonly device: DeviceLogin;
      readonly trustedDevice: boolean;
    }
  | {
      readonly status: "wrong_password";
      readonly accountId: number;
      readonly trustedDevice: boolean;
      readonly locksAccount: boolean;
    }
  | { readonly status: "locked"; readonly accountId: number }
  | { readonly status: "unknown_user" }
  | { readonly status: "address_blocked"; readonly blocksAddress: boolean };

// アカウントがない場合も検証する。応答時間からアカウントの有無を判別不可にするため。
const DUMMY_HASH = await hashPassword(randomBytes(16).toString("base64url"));

type SelectAccountFailedSqlReturned = {
  failed_attempts: number;
  locked_until: Date | null;
};
const SELECT_ACCOUNT_FAILED_SQL = `
SELECT
  failed_attempts
, locked_until
FROM
  accounts
WHERE
  id = $1
FOR UPDATE
`;

const UPDATE_ACCOUNT_FAILED_SQL = `
UPDATE accounts SET
  failed_attempts = $2
, locked_until = $3
WHERE
  id = $1
`;

async function reserveAccountAttempt(
  db: DataBase,
  limits: LoginLimits,
  accountId: number,
  now: Date,
): Promise<{ allowed: boolean; locks: boolean }> {
  return await transaction(db, async (client) => {
    const { rows } = await client.query<SelectAccountFailedSqlReturned>(SELECT_ACCOUNT_FAILED_SQL, [accountId]);
    const row = rows[0];
    if (row == null) {
      return { allowed: false, locks: false };
    }
    if (row.locked_until != null && row.locked_until.getTime() > now.getTime()) {
      return { allowed: false, locks: false };
    }
    const failedAttempts = (row.locked_until == null ? row.failed_attempts : 0) + 1;
    const locks = failedAttempts >= limits.maxFailedAttempts;
    await client.query(UPDATE_ACCOUNT_FAILED_SQL, [
      accountId,
      failedAttempts,
      locks ? new Date(now.getTime() + limits.lockoutMs) : null,
    ]);
    return { allowed: true, locks };
  });
}

type AccountRow = {
  readonly id: number;
  readonly username: string;
  readonly display_name: string;
  readonly password_hash: string;
};
const SELECT_ACCOUNT_SQL = `
SELECT
  id
, username
, display_name
, password_hash
FROM
  accounts
WHERE
  username = $1
`;

const UPDATE_ACCOUNT_RESET_FAILED_SQL = `
UPDATE accounts SET
  failed_attempts = 0
, locked_until = NULL
WHERE
  id = $1
`;

/**
 * ユーザー名とパスワードを検証する。失敗の回数をカウントして、上限に達したアカウントと接続元を制限する。
 * パスワードがスキーマの最大文字数を超過する場合は、例外をスローするためスキーマで検証した値を指定する。
 *
 * @returns `status`で区別する認証の状態。
 *   - `ok`: 認証成功。`device.token`は`deviceCookie()`でブラウザに保持させる。
 *   - `wrong_password`: パスワードの不一致。`locksAccount`が`true`の場合は、この失敗でアカウントをロックした。
 *   - `locked`: アカウントのロック中。パスワードが正しい場合も、この値を返却する。
 *   - `unknown_user`: アカウントなし。
 *   - `address_blocked`: 接続元の遮断中。`blocksAddress`が`true`の場合は、この試行で遮断を開始した。
 */
export async function authenticate(db: DataBase, limits: LoginLimits, input: AuthInput): Promise<AuthResult> {
  const { username, password, remoteAddress, deviceToken, userAgent } = input;
  if (graphemeLength(password) > passwordField.options.maxLength) {
    throw new Error(`パスワードが最大文字数（${passwordField.options.maxLength}）を超過しています。`);
  }
  const now = new Date();
  const trustedDevice = await reserveDeviceAttempt(db, limits, deviceToken, username, now);
  const countsAddress = !trustedDevice && remoteAddress != null;

  if (countsAddress) {
    const reserved = await reserveAddressAttempt(db, limits, remoteAddress, now);
    if (!reserved.allowed) {
      await verifyPassword(password, DUMMY_HASH);
      return { status: "address_blocked", blocksAddress: reserved.blocks };
    }
  }

  const { rows } = await db.query<AccountRow>(SELECT_ACCOUNT_SQL, [username]);
  const row = rows[0];
  if (row == null) {
    await verifyPassword(password, DUMMY_HASH);
    return { status: "unknown_user" };
  }

  const attempt = trustedDevice
    ? { allowed: true, locks: false }
    : await reserveAccountAttempt(db, limits, row.id, now);
  // ロック中の場合も、検証して応答時間を一致させる。
  const ok = await verifyPassword(password, row.password_hash);
  if (!attempt.allowed) {
    return { status: "locked", accountId: row.id };
  }
  if (!ok) {
    return {
      status: "wrong_password",
      accountId: row.id,
      trustedDevice,
      locksAccount: attempt.locks,
    };
  }

  // 記録済みの端末から成功した場合も、アカウントの失敗回数とロックは保持する。
  // 本人がログインする度に削除した場合は、第三者が他の端末から試行可能な回数が増加する。
  if (!trustedDevice) {
    await db.query(UPDATE_ACCOUNT_RESET_FAILED_SQL, [row.id]);
  }
  if (countsAddress) {
    await refundAddressAttempt(db, remoteAddress);
  }
  const device = await recordDeviceLogin(db, limits, row.id, deviceToken, userAgent, now);
  await sweepDevices(db, now);
  await sweepAddressFailures(db, limits, now);
  return {
    status: "ok",
    account: { id: row.id, username: row.username, displayName: row.display_name },
    device,
    trustedDevice,
  };
}

type InsertAccountSqlReturned = {
  id: number;
};
const INSERT_ACCOUNT_SQL = `
INSERT INTO accounts (
  username
, display_name
, password_hash
) VALUES ($1, $2, $3)
RETURNING id
`;

/**
 * アカウントを作成する。
 * ユーザー名が既存のアカウントと重複する場合は、DBのエラーをそのままスローする。
 *
 * @param password 平文のパスワード。
 *   ハッシュにして保存する。
 * @returns 作成したアカウントのID。
 */
export async function createAccount(
  db: DataBase,
  username: string,
  displayName: string,
  password: string,
): Promise<number> {
  const { rows } = await db.query<InsertAccountSqlReturned>(INSERT_ACCOUNT_SQL, [
    username,
    displayName,
    await hashPassword(password),
  ]);
  const row = rows[0];
  if (row == null) {
    throw new Error("アカウントを作成できませんでした。");
  }
  return row.id;
}

export type ChangePasswordResult =
  | { readonly status: "ok" }
  | { readonly status: "wrong_password"; readonly locksAccount: boolean }
  | { readonly status: "locked" }
  | { readonly status: "same_as_current" };

type SelectPasswordHashSqlReturned = {
  password_hash: string;
};
const SELECT_PASSWORD_HASH_SQL = `
SELECT
  password_hash
FROM
  accounts
WHERE
  id = $1
`;

const UPDATE_PASSWORD_HASH_SQL = `
UPDATE accounts SET
  password_hash = $2
, failed_attempts = 0
, locked_until = NULL
WHERE
  id = $1
`;

/**
 * 現在のパスワードを検証してから、パスワードを変更する。
 * 現在のパスワードの誤りは、ログインの失敗と同じ回数にカウントする。上限に達した場合はアカウントをロックする。
 * アカウントがない場合とパスワードがスキーマの最大文字数を超過する場合は例外をスローする。
 *
 * @returns `status`で区別する変更の状態。
 *   - `ok`: 変更成功。失敗の回数とロックはリセットする。
 *   - `wrong_password`: 現在のパスワードの不一致。`locksAccount`が`true`の場合は、この失敗でアカウントをロックした。
 *   - `locked`: アカウントのロック中。現在のパスワードが正しい場合も、この値を返却する。
 *   - `same_as_current`: 変更なし。新しいパスワードが現在のものと同じため。失敗の回数とロックはリセットする。
 */
export async function changePassword(
  db: DataBase,
  limits: LoginLimits,
  accountId: number,
  currentPassword: string,
  newPassword: string,
): Promise<ChangePasswordResult> {
  const maxLength = passwordField.options.maxLength;
  if (graphemeLength(currentPassword) > maxLength || graphemeLength(newPassword) > maxLength) {
    throw new Error(`パスワードが最大文字数（${maxLength}）を超過しています。`);
  }
  const { rows } = await db.query<SelectPasswordHashSqlReturned>(SELECT_PASSWORD_HASH_SQL, [accountId]);
  const row = rows[0];
  if (row == null) {
    throw new Error(`アカウントが存在しません: id=${accountId}`);
  }
  const attempt = await reserveAccountAttempt(db, limits, accountId, new Date());
  const ok = await verifyPassword(currentPassword, row.password_hash);
  if (!attempt.allowed) {
    return { status: "locked" };
  }
  if (!ok) {
    return { status: "wrong_password", locksAccount: attempt.locks };
  }
  if (currentPassword.normalize("NFC") === newPassword.normalize("NFC")) {
    await db.query(UPDATE_ACCOUNT_RESET_FAILED_SQL, [accountId]);
    return { status: "same_as_current" };
  }
  await db.query(UPDATE_PASSWORD_HASH_SQL, [accountId, await hashPassword(newPassword)]);
  return { status: "ok" };
}
