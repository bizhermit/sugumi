const PREFIX = "__Host-";

export type CookieOptions = {
  readonly maxAge?: number;
  readonly sameSite?: "Lax" | "Strict";
};

/**
 * リクエストのCookieから値を取得する。
 *
 * @param name `__Host-`を除外した名前。
 *   `hostCookie()`に指定したものと同じにする。
 * @returns Cookieの値。
 *   Cookieがない場合は`undefined`。
 *   値は受信したままで検証していない。
 */
export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.get("cookie");
  if (header == null) return undefined;
  const key = PREFIX + name;
  for (const pair of header.split(";")) {
    const index = pair.indexOf("=");
    if (index < 0) continue;
    if (pair.slice(0, index).trim() === key) {
      return pair.slice(index + 1).trim();
    }
  }
  return undefined;
}

/**
 * Set-Cookieヘッダーの値を生成する。
 * 名前に`__Host-`を付与して、`Path=/`・`Secure`・`HttpOnly`を指定する。そのため、HTTPSで配信する同じホストにのみ送信され、スクリプトからは読み取り不可。
 *
 * @param value Cookieの値。
 *   そのまま設定する。
 *   Cookieに使用不可の文字（`;`や空白等）を含む値を指定してはならない。
 * @param options.maxAge 秒数。
 *   省略した場合はブラウザを閉じるまで保持される。
 * @param options.sameSite `SameSite`に指定する値。
 *   省略した場合は`Lax`。
 */
export function hostCookie(name: string, value: string, options: CookieOptions = {}): string {
  let cookie = `${PREFIX}${name}=${value}; Path=/; Secure; HttpOnly; SameSite=${options.sameSite ?? "Lax"}`;
  if (options.maxAge != null) {
    cookie += `; Max-Age=${options.maxAge}`;
  }
  return cookie;
}

/**
 * `hostCookie()`で設定したCookieをブラウザから削除するためのSet-Cookieヘッダーの値を生成する。
 */
export function clearHostCookie(name: string): string {
  return hostCookie(name, "", { maxAge: 0 });
}
