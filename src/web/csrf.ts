/*
 * CSRF対策としてルートの処理前に次の2つを両方実行する。
 * 1. `isSameOrigin`: ブラウザが設定するヘッダーでリクエスト元を検証する。
 * 2. `verifyCsrfToken`: Cookieのトークンとフォームの`_csrf`を検証する。
 */

import { randomBytes, timingSafeEqual } from "node:crypto";
import { hostCookie, readCookie } from "./cookie.ts";
import { slot } from "./slot.ts";
import { CSRF_FIELD_NAME } from "./_shared/csrf.ts";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const COOKIE_NAME = "csrf";
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/; // 32バイトのbase64url

export const csrfSlot = slot<string>("csrf");

/**
 * CSRFの検証をしないメソッド（GET・HEAD・OPTIONS）の場合は`true`。
 */
export function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method);
}

/**
 * 同じオリジンのページから送信されたリクエストの場合は`true`。
 * GET・HEAD・OPTIONSは、検証せずに`true`を返却する。
 * Sec-Fetch-Siteヘッダーがある場合はその値で判定する。アドレスバーへの入力等の`none`も許容する。ない場合はOriginとHostを比較する。どちらかがない場合は、`false`を返却する。
 */
export function isSameOrigin(req: Request): boolean {
  if (SAFE_METHODS.has(req.method)) return true;

  const site = req.headers.get("sec-fetch-site");
  if (site != null) {
    return site === "same-origin" || site === "none";
  }

  // 設定しないクライアントは、OriginとHostを比較する。
  // スキームはリバースプロキシが設定するX-Forwarded-Protoを使用する。
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin == null || host == null) return false;
  const proto = req.headers.get("x-forwarded-proto") ?? "http";
  return origin === `${proto}://${host}`;
}

/**
 * CookieからCSRFトークンを取得する。
 *
 * @returns CSRFトークン。
 *   - Cookieがない場合: `undefined`
 *   - `createCsrfToken()`が生成する形式でない場合: `undefined`
 */
export function readCsrfToken(req: Request): string | undefined {
  const value = readCookie(req, COOKIE_NAME);
  return value != null && TOKEN_PATTERN.test(value) ? value : undefined;
}

/**
 * 推測不可のCSRFトークン（32バイトの乱数のbase64url）を新しく生成する。
 */
export function createCsrfToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * CSRFトークンをブラウザに保持させるSet-Cookieヘッダーの値を生成する。
 */
export function createCsrfCookie(token: string): string {
  return hostCookie(COOKIE_NAME, token);
}

/**
 * フォームの`_csrf`がCookieのトークンと一致する場合は`true`。
 *
 * @param token `readCsrfToken()`の戻り値。
 *   `undefined`の場合は`false`を返却する。
 */
export function verifyCsrfToken(form: FormData, token: string | undefined): boolean {
  const submitted = form.get(CSRF_FIELD_NAME);
  if (token == null || typeof submitted !== "string" || submitted.length !== token.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(submitted), Buffer.from(token));
}
