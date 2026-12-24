import {
  createI18n,
  DEFAULT_LOCALE,
  localeFromAcceptLanguage,
  SUPPORTED_LOCALES,
  toLocale,
  type I18n,
  type Locale,
  type Messages,
} from "../lib/_shared/i18n.ts";
import { listAssets } from "./assets.ts";
import { readCookie } from "./cookie.ts";
import { slot } from "./slot.ts";
import { I18N_ASSETS_DIRECTORY } from "./_shared/i18n.ts";

export const LOCALE_COOKIE_NAME = "lang";

function loadMessages(locale: Locale): Messages {
  const messages: Record<string, string> = {};
  for (const { name, body } of listAssets()) {
    if (!name.startsWith(I18N_ASSETS_DIRECTORY)) continue;
    const [fileLocale] = name.slice(I18N_ASSETS_DIRECTORY.length).split(".");
    if (fileLocale !== locale) continue;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 値が全て文字列であることを`scripts/build-assets.ts`が検査しているため。
    Object.assign(messages, JSON.parse(body.toString()) as Messages);
  }
  return messages;
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `SUPPORTED_LOCALES`の全ての言語をキーにしている。
const I18N = Object.fromEntries(
  SUPPORTED_LOCALES.map((locale) => [locale, createI18n(locale, loadMessages(locale))]),
) as Readonly<Record<Locale, I18n>>;

/**
 * リクエストの言語をCookie、Accept-Languageヘッダー、既定の言語の順に決定する。
 */
export function resolveI18n(req: Request): I18n {
  const locale =
    toLocale(readCookie(req, LOCALE_COOKIE_NAME) ?? "") ??
    localeFromAcceptLanguage(req.headers.get("accept-language") ?? "") ??
    DEFAULT_LOCALE;
  return I18N[locale];
}

export const i18nSlot = slot<I18n>("i18n");
