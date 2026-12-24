export const ASSETS_PREFIX = "/_assets/";

/**
 * アセットを配信するURLを生成する。
 *
 * @param name `dist/public/`からの相対パス。
 * @param version 内容が変更された場合に変更される値。
 *   URLを変更してブラウザに新しい内容を取得させる。
 */
export function assetUrl(name: string, version: string): string {
  return `${ASSETS_PREFIX}${name}?v=${version}`;
}
