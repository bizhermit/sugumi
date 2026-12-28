import type { I18nAddon, Locale } from "../../lib/_shared/i18n.ts";
import { assetUrl } from "./asset-url.ts";

export const I18N_ASSETS_DIRECTORY = "locales/";

export const I18N_VERSION_META_NAME = "i18n-version";

/**
 * 言語リソースを配信するURLを生成する。
 *
 * @param addon 追加の言語リソースの名前（`<言語>.<addon>.json`の`<addon>`）。
 *   `undefined`の場合は基本の言語リソース（`<言語>.json`）。
 */
export function i18nUrl(locale: Locale, addon: I18nAddon | undefined, version: string): string {
  const file = addon == null ? `${locale}.json` : `${locale}.${addon}.json`;
  return assetUrl(`${I18N_ASSETS_DIRECTORY}${file}`, version);
}
