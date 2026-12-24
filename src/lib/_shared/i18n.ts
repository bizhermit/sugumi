import type { I18nAddon, I18nTexts } from "./i18n-texts.ts";

export type { I18nAddon } from "./i18n-texts.ts";

export const SUPPORTED_LOCALES = ["ja", "en"] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "ja";

export type Messages = Readonly<Record<string, string>>;
export type MessageParams = Readonly<Record<string, unknown>>;

export type I18nKey = keyof I18nTexts;

export type I18nKeyOf<A extends I18nAddon> =
  | Exclude<I18nKey, `${I18nAddon}.${string}`>
  | Extract<I18nKey, `${A}.${string}`>;

export type Translate<K extends I18nKey = I18nKey> = <Key extends K>(
  key: Key,
  ...params: [I18nTexts[Key]] extends [never] ? [] : [params: Readonly<Record<I18nTexts[Key], unknown>>]
) => string;
export type TranslateDynamic = (key: string, params?: MessageParams) => string;

/**
 * `t`と`$t`は同じ関数。`t`はキーと挿入する値の名前を型で検査する。`$t`は実行時に決定されるキーを許容する。
 */
export type I18n<K extends I18nKey = I18nKey> = {
  readonly locale: Locale;
  readonly t: Translate<K>;
  readonly $t: TranslateDynamic;
};

/**
 * 追加の言語リソース（`<言語>.<addon>.json`）の文言のキーの前に`<addon>.`を付与する。
 */
export function withAddonPrefix(addon: string, messages: Messages): Messages {
  return Object.fromEntries(Object.entries(messages).map(([key, text]) => [`${addon}.${key}`, text]));
}

const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/**
 * @returns `text`中の`{{名前}}`の名前。
 *   同じ名前が複数ある場合はその数の分を含む。
 */
export function placeholderNames(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map(([, name = ""]) => name);
}

/**
 * 文言を取得する関数（`t`・`$t`）を生成する。
 * 文言中の`{{名前}}`は、`params`の同じ名前の値に置換する。文言がないキーはキーをそのまま返却する。値がない`{{名前}}`はそのまま保持する。
 *
 * @param messages `locale`の文言。
 */
export function createI18n(locale: Locale, messages: Messages): I18n {
  const translateDynamic: TranslateDynamic = (key, params) => {
    // プロトタイプ鎖の値を文言として取得しない。
    const text = Object.hasOwn(messages, key) ? messages[key] : undefined;
    if (text == null) return key;
    if (params == null) return text;
    return text.replace(PLACEHOLDER, (placeholder, name: string) => {
      const value = Object.hasOwn(params, name) ? params[name] : undefined;
      // oxlint-disable-next-line typescript/no-base-to-string -- 値には文字列に変換可能なもの（数値や日時等）を指定する。
      return value == null ? placeholder : String(value);
    });
  };
  return { locale, t: translateDynamic, $t: translateDynamic };
}

/**
 * 言語タグ（`en-US`等）を対応している言語に変換する。
 * 地域等の差異は無視して、言語の部分のみで決定する。
 *
 * @returns 対応している言語。
 *   対応していない言語の場合は`undefined`。
 */
export function toLocale(tag: string): Locale | undefined {
  const language = tag.trim().toLowerCase().split("-")[0];
  return SUPPORTED_LOCALES.find((locale) => locale === language);
}

// ヘッダーは送信側が自由に記述可能なため、先頭からこの件数までのみ解釈する。
const MAX_LANGUAGE_RANGES = 10;

/**
 * Accept-Languageヘッダーの値から優先度（`q`）が最も高い対応言語を返却する。
 * 優先度が同じ場合は、先に記述されたものを選択する。`q=0`のものは選択しない。
 *
 * @returns 優先度が最も高い対応言語。
 *   対応している言語が含まれていない場合は`undefined`。
 */
export function localeFromAcceptLanguage(header: string): Locale | undefined {
  const ranges = header.split(",", MAX_LANGUAGE_RANGES).map((range) => {
    const [tag = "", ...params] = range.split(";");
    const q = params.map((param) => param.trim().toLowerCase()).find((param) => param.startsWith("q="));
    return { tag, q: q == null ? 1 : Number(q.slice(2)) || 0 };
  });
  ranges.sort((a, b) => b.q - a.q);
  for (const { tag, q } of ranges) {
    const locale = q > 0 ? toLocale(tag) : undefined;
    if (locale != null) return locale;
  }
  return undefined;
}
