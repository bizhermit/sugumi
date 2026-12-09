import { globSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, withAddonPrefix, type Messages } from "../src/lib/_shared/i18n.ts";

export type I18nFile = {
  readonly file: string;
  readonly addon: string | undefined;
  /**
   * 引くときのキーと文言。
   */
  readonly messages: Messages;
};

function isMessages(value: unknown): value is Messages {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every((text) => typeof text === "string")
  );
}

// <lang>.json は、ファイル中のキーのまま引く。<lang>.<addon>.json は、<addon>.<key> で引く。
const I18N_FILE = /^([^.]+)(?:\.([^.]+))?\.json$/;

/**
 * locales/ の言語リソースを読む。
 * 誤りがあれば、その内容を出力して、終了コード1でプロセスを終える。
 *
 * @param options.allowGaps 言語間のファイルとキーの過不足を調べない。
 */
export function loadI18nFiles(options: { readonly allowGaps: boolean }): I18nFile[] {
  const errors: string[] = [];
  const files: I18nFile[] = [];
  // 言語だけが違うファイルを、言語ごとにまとめる。
  const resources = new Map<string, Map<string, I18nFile>>();

  for (const path of globSync("locales/*").toSorted()) {
    const [, locale, addon] = I18N_FILE.exec(basename(path)) ?? [];
    if (locale == null || !SUPPORTED_LOCALES.some((supported) => supported === locale)) {
      errors.push(`${path}: 対応していない言語が指定されています: ${locale ?? basename(path)}`);
      continue;
    }
    const messages: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!isMessages(messages)) {
      errors.push(`${path}: 言語ファイルのフォーマットが不正です。`);
      continue;
    }
    const file = { file: path, addon, messages: addon == null ? messages : withAddonPrefix(addon, messages) };
    files.push(file);

    const name = addon == null ? "locales/*.json" : `locales/*.${addon}.json`;
    let resource = resources.get(name);
    if (resource == null) {
      resource = new Map();
      resources.set(name, resource);
    }
    resource.set(locale, file);
  }

  if (!options.allowGaps) {
    for (const [name, resource] of resources) {
      const base = resource.get(DEFAULT_LOCALE);
      for (const locale of SUPPORTED_LOCALES) {
        const current = resource.get(locale);
        if (current == null) {
          errors.push(`${name}: ${locale} のファイルが存在しません。`);
          continue;
        }
        if (base == null) continue;
        const missing = Object.keys(base.messages).filter((key) => !Object.hasOwn(current.messages, key));
        const extra = Object.keys(current.messages).filter((key) => !Object.hasOwn(base.messages, key));
        for (const key of missing) errors.push(`${current.file}: キーが存在しません: ${key}`);
        for (const key of extra) {
          errors.push(`${current.file}: ${DEFAULT_LOCALE} のファイルに存在しないキーです: ${key}`);
        }
      }
    }
  }

  if (errors.length > 0) {
    console.error(`言語リソースに誤りがあります:\n${errors.join("\n")}`);
    process.exit(1);
  }
  return files;
}
