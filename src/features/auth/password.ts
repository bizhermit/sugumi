/*
 * ハッシュは`scrypt$N$r$p$ソルト$ハッシュ`の形で保存する。ソルトとハッシュはbase64urlにする。
 * パラメーターも一緒に保存するため、`PARAMS`を強くした場合も既存のハッシュはそのまま検証可能。
 */

import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const PARAMS = { N: 2 ** 15, r: 8, p: 3 };
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;

function derive(password: string, salt: Buffer, params: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // 符号化が異なる同じ文字は別のパスワードとして計算されるため、正規化してから計算する。
    scrypt(
      password.normalize("NFC"),
      salt,
      KEY_LENGTH,
      // Node.jsの既定の`maxmem`（32MiB）には、`PARAMS`の計算に使用するメモリ（約128×`N`×`r`バイト）が収まらないため上限を引き上げる。
      { ...params, maxmem: 256 * params.N * params.r },
      (err, key) => {
        if (err != null) {
          reject(err);
        } else {
          resolve(key);
        }
      },
    );
  });
}

/**
 * パスワードを保存用のハッシュに変換する。毎回ソルトを生成するため、同じパスワードの場合もハッシュは異なる。
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await derive(password, salt, PARAMS);
  return ["scrypt", PARAMS.N, PARAMS.r, PARAMS.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

/**
 * `password`が`hash`の生成に使用したパスワードと同じ場合は`true`。
 *
 * @param hash `hashPassword()`が返却したハッシュ。
 *   `$`で区切った項目が不足するものや`scrypt`で始まらないものを指定した場合は`false`を返却する。
 *   `N`・`r`・`p`がscryptのパラメーターとして不正なもの（数値でない等）を指定した場合は例外をスローする。
 */
export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  const [scheme, n, r, p, salt, key] = hash.split("$");
  if (scheme !== "scrypt" || n == null || r == null || p == null || salt == null || key == null) {
    return false;
  }
  const expected = Buffer.from(key, "base64url");
  const actual = await derive(password, Buffer.from(salt, "base64url"), { N: Number(n), r: Number(r), p: Number(p) });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
