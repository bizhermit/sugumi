// パスとクエリを取得するための仮のオリジン。リクエストのHostとは関係しない。
const BASE_URL = "http://localhost";

const VISIBLE_ASCII = /^[\x21-\x7e]*$/;

/**
 * リクエストターゲット（Nodeの`req.url`）を解析して返却する。
 * 次のどれかに該当する場合は、`undefined`を返却する。
 * - `/`で始まらない。
 * - `//`で始まるか、パスに`\`を含む。
 * - `#`か、表示可能なASCII以外の文字（空白・制御文字・非ASCIIの文字）を含む。
 *
 * @returns 解析したURL。
 *   使用可能な項目は`pathname`と`search`のみ。
 *   オリジンには仮の値が設定される。
 *   `pathname`は`.`と`..`を除去した値。`"`や`{`等の文字はパーセントエンコードする。
 */
export function parseRequestUrl(target: string): URL | undefined {
  // タブと改行はURLの解析で除去されるため、`/<タブ>/host/path`が`//host/path`として解析される。
  // `#`以降はURLの解析で破棄されるため、受信したものと異なるパスやクエリで処理する。
  if (!VISIBLE_ASCII.test(target) || target.includes("#")) return undefined;

  const queryStart = target.indexOf("?");
  const path = queryStart === -1 ? target : target.slice(0, queryStart);
  // `http://host/path`の形はプロキシ宛てのもの。ブラウザもリバースプロキシも、アプリには送信しない。
  // 許可した場合はホスト部がどのホストでもこのアプリ宛てとして処理するため、RFC 9112が許可を要求していても拒否する。
  if (!path.startsWith("/")) return undefined;
  // URLの解析はパスの`\`を`/`と同じものとして処理する。そのため、`//host/path`と`/\host/path`は`host`をホスト名として解析する。`/a\b`は`/a/b`として解析する。
  // nginxは`/host/path`や`/a\b`として処理するため、許可した場合はリバースプロキシがパスごとに適用する制限を回避可能。
  if (path.startsWith("//") || path.includes("\\")) return undefined;

  return URL.parse(target, BASE_URL) ?? undefined;
}
