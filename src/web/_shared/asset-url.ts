export const ASSETS_PREFIX = "/_assets/";

export function assetUrl(name: string, version: string): string {
  return `${ASSETS_PREFIX}${name}?v=${version}`;
}
