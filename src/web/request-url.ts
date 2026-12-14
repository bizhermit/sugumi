// パスとクエリを取り出すための仮のオリジンで、リクエストのHostとは関係しない。
const BASE_URL = "http://localhost";

const VISIBLE_ASCII = /^[\x21-\x7e]*$/;

/**
 * リクエストターゲット（Nodeの`req.url`）を解析して返す。
 * `/`で始まるパスとクエリの形でない場合と、解析するとパスが送られてきたものと変わる場合は、undefinedを返す。
 * ただし、`.`と`..`は取り除いて返す。
 *
 * @returns 意味を持つのはpathnameとsearchだけで、オリジンは仮のものが入る。
 */
export function parseRequestUrl(target: string): URL | undefined {
  // タブと改行はURLの解析で取り除かれるため、`/<タブ>/host/path`が`//host/path`として解析される。
  // `#`以降はURLの解析で捨てられ、送られてきたものと違うパスやクエリで処理することになる。
  if (!VISIBLE_ASCII.test(target) || target.includes("#")) return undefined;

  const queryStart = target.indexOf("?");
  const path = queryStart === -1 ? target : target.slice(0, queryStart);
  // `http://host/path`の形はプロキシ宛てのもので、ブラウザもリバースプロキシもアプリには送らない。
  // 受け付けるとホスト部を黙って捨てることになるため、RFC 9112が受け付けを求めていても拒否する。
  if (!path.startsWith("/")) return undefined;
  // URLの解析はパスの`\`を`/`と同じに扱うため、`//host/path`と`/\host/path`はhostがホスト名になり、`/a\b`は`/a/b`になる。
  // nginxは`/host/path`や`/a\b`として扱うため、受け付けるとリバースプロキシがパスごとに掛ける制限をすり抜けられる。
  if (path.startsWith("//") || path.includes("\\")) return undefined;

  return URL.parse(target, BASE_URL) ?? undefined;
}
