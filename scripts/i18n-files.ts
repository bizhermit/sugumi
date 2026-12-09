import { globSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { SUPPORTED_LOCALES, withAddonPrefix, type Messages } from "../src/lib/_shared/i18n.ts";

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

function section(title: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : [`${title}:\n${lines.map((line) => `- ${line}`).join("\n")}`];
}

/**
 * locales/ の言語リソースを読む。
 * 誤りがあれば、その内容を出力して、終了コード1でプロセスを終える。
 *
 * @param options.allowGaps 言語間のファイルとキーの過不足を調べない。
 */
export function loadI18nFiles(options: { readonly allowGaps: boolean }): I18nFile[] {
  const unreadable: string[] = [];
  const duplicates: string[] = [];
  const shortages: string[] = [];

  const files: I18nFile[] = [];
  // 言語ごとの、引くときのキーとそのキーを持つファイル。
  const owners = new Map<string, Map<string, I18nFile>>();
  // addonごとの、言語とそのファイル。読み取れなかったファイルは undefined にする。
  const groups = new Map<string | undefined, Map<string, I18nFile | undefined>>();

  for (const path of globSync("locales/*").toSorted()) {
    const [, locale, addon] = I18N_FILE.exec(basename(path)) ?? [];
    if (locale == null) {
      unreadable.push(`${path}: ファイル名が <言語>.json、<言語>.<addon>.json のどちらでもありません`);
      continue;
    }
    if (!SUPPORTED_LOCALES.some((supported) => supported === locale)) {
      unreadable.push(`${path}: 対応していない言語です`);
      continue;
    }

    let group = groups.get(addon);
    if (group == null) {
      group = new Map();
      groups.set(addon, group);
    }
    group.set(locale, undefined);

    const text = readFileSync(path, "utf8");
    let messages: unknown;
    try {
      messages = JSON.parse(text);
    } catch {
      unreadable.push(`${path}: JSON形式ではありません`);
      continue;
    }
    if (!isMessages(messages)) {
      unreadable.push(`${path}: キーと文字列の組ではありません`);
      continue;
    }
    const file = { file: path, addon, messages: addon == null ? messages : withAddonPrefix(addon, messages) };
    files.push(file);
    group.set(locale, file);

    let owner = owners.get(locale);
    if (owner == null) {
      owner = new Map();
      owners.set(locale, owner);
    }
    // 同じ言語の中でキーが重なると、どちらの文言になるかが読み込む順で変わる。
    for (const key of Object.keys(file.messages)) {
      const other = owner.get(key);
      if (other == null) {
        owner.set(key, file);
      } else {
        const [plain, added] = addon == null ? [file, other] : [other, file];
        duplicates.push(`\`${key}\`: ${plain.file}, ${added.file}`);
      }
    }
  }

  if (!options.allowGaps) {
    for (const [addon, group] of groups) {
      const loaded: I18nFile[] = [];
      for (const locale of SUPPORTED_LOCALES) {
        const file = group.get(locale);
        if (file != null) {
          loaded.push(file);
        } else if (!group.has(locale)) {
          const name = addon == null ? `${locale}.json` : `${locale}.${addon}.json`;
          unreadable.push(`locales/${name}: ファイルが存在しません`);
        }
      }
      const keys = new Set(loaded.flatMap((file) => Object.keys(file.messages)));
      for (const key of keys) {
        const lacking = loaded.filter((file) => !Object.hasOwn(file.messages, key));
        if (lacking.length === 0) continue;
        // ファイル中のキーで示す。
        const written = addon == null ? key : key.slice(addon.length + 1);
        shortages.push(`\`${written}\`: ${lacking.map((file) => file.file).join(", ")}`);
      }
    }
  }

  const errors = [
    ...section("言語リソースファイルが読み取れません", unreadable),
    ...section("言語リソースにキー重複があります", duplicates),
    ...section("言語リソースにキー不足があります", shortages),
  ];
  if (errors.length > 0) {
    console.error(errors.join("\n\n"));
    process.exit(1);
  }
  return files;
}
