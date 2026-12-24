/*
 * 全レスポンスに設定するセキュリティヘッダーは、許可を最小にしている。外部のスクリプト・スタイル・iframeを使用しない前提であるため。
 * 緩和する画面はそのレスポンスに同じ名前のヘッダーを設定する。同じ名前のヘッダーが既にある場合は、ここでは変更しない。
 */

export type CspDirectives = Readonly<Record<string, readonly string[]>>;

const DEFAULT_CSP: CspDirectives = {
  "default-src": ["'none'"],
  "script-src": ["'self'"],
  "style-src": ["'self'"],
  "img-src": ["'self'"],
  "font-src": ["'self'"],
  "connect-src": ["'self'"],
  "manifest-src": ["'self'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
  "base-uri": ["'none'"],
  // `innerHTML`等への文字列の代入を禁止して、DOM経由のXSSを防止する。
  "require-trusted-types-for": ["'script'"],
  "trusted-types": ["'none'"],
};

/**
 * Content-Security-Policyヘッダーの値を生成する。
 *
 * @param overrides 既定から変更するディレクティブ。
 *   空の配列を指定した場合は、そのディレクティブを出力しない。
 */
export function contentSecurityPolicy(overrides: CspDirectives = {}): string {
  return Object.entries({ ...DEFAULT_CSP, ...overrides })
    .filter(([, sources]) => sources.length > 0)
    .map(([name, sources]) => [name, ...sources].join(" "))
    .join("; ");
}

const PERMISSIONS = [
  "accelerometer",
  "autoplay",
  "camera",
  "display-capture",
  "encrypted-media",
  "fullscreen",
  "geolocation",
  "gyroscope",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "picture-in-picture",
  "screen-wake-lock",
  "serial",
  "usb",
  "xr-spatial-tracking",
];

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy": contentSecurityPolicy(),
  // Content-Typeを無視した推測をさせない。
  "x-content-type-options": "nosniff",
  // ログイン後の画面が共有PCのブラウザやプロキシに保持されないよう、既定ではキャッシュさせない。
  // キャッシュしてよいレスポンス（アセット等）は、自分でCache-Controlを設定する。
  "cache-control": "no-store",
  // HTTPSで配信する前提で設定する。ブラウザはHTTPで受信したHSTSを無視するため、開発中の`http://localhost`には影響しない。
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  // `no-referrer`にした場合はブラウザが同一オリジンへのPOSTのOriginにも`null`を設定するため、OriginによるCSRF対策が機能しない。
  "referrer-policy": "same-origin",
  // `frame-ancestors`を解釈しない古いブラウザ向け。
  "x-frame-options": "DENY",
  // 他オリジンのウィンドウやリソースから分離する。
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-embedder-policy": "require-corp",
  "cross-origin-resource-policy": "same-origin",
  // `PERMISSIONS`に列挙したブラウザの機能を使用させない。使用する画面は自分で再設定する。
  "permissions-policy": PERMISSIONS.map((feature) => `${feature}=()`).join(", "),
};

/**
 * `headers`に`SECURITY_HEADERS`を設定する。既に同じ名前のヘッダーがある場合はその値を保持する。
 */
export function applySecurityHeaders(headers: Headers): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(name)) {
      headers.set(name, value);
    }
  }
}
