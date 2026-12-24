/**
 * 利用者が送信したログイン後の遷移先をこのサイトの中のパスのみに制限する。
 *
 * @returns パスとクエリ。
 *   `/`で始まらないものや他のサイトへ遷移するものの場合は、`undefined`を返却する。
 */
export function toReturnPath(value: string | null | undefined): string | undefined {
  if (value == null || !value.startsWith("/")) {
    return undefined;
  }
  const url = new URL(value, "http://localhost");
  if (url.origin !== "http://localhost") {
    return undefined;
  }
  // `..`の除去で`/..//evil.example`が`//evil.example`（スキーム相対URL）に変換されるため、正規化後の値で検証する。
  if (url.pathname.startsWith("//") || url.pathname.startsWith("/\\")) {
    return undefined;
  }
  return url.pathname + url.search;
}
