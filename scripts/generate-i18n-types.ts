/**
 * locales/ の言語リソースから、文言のキーの型（src/lib/_shared/i18n-texts.ts）を生成する。
 * > node scripts/generate-i18n-types.ts <options>
 * `--check`: 生成済みのファイルが locales/ と合っているかを確かめる。
 * `--allow-missing-locales`: 言語間のファイルとキーの過不足を調べない。
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { placeholderNames } from "../src/lib/_shared/i18n.ts";
import { loadI18nFiles } from "./i18n-files.ts";

const OUT_FILE = "src/lib/_shared/i18n-texts.ts";

const texts = new Map<string, Set<string>>();
const addons = new Set<string>();
for (const { addon, messages } of loadI18nFiles({ allowGaps: process.argv.includes("--allow-missing-locales") })) {
  if (addon != null) addons.add(addon);
  for (const [key, text] of Object.entries(messages)) {
    let names = texts.get(key);
    if (names == null) {
      names = new Set();
      texts.set(key, names);
    }
    for (const name of placeholderNames(text)) names.add(name);
  }
}

const lines = [...texts]
  .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  .map(([key, names]) => {
    const type =
      names.size === 0
        ? "never"
        : [...names]
            .toSorted()
            .map((name) => JSON.stringify(name))
            .join(" | ");
    return `  ${JSON.stringify(key)}: ${type};`;
  });

const addonType =
  addons.size === 0
    ? "never"
    : [...addons]
        .toSorted()
        .map((addon) => JSON.stringify(addon))
        .join(" | ");

const output = `// scripts/generate-i18n-types.ts が locales/ から生成する。直接編集しない。

export type I18nTexts = {
${lines.join("\n")}
};

export type I18nAddon = ${addonType};
`;

const current = existsSync(OUT_FILE) ? readFileSync(OUT_FILE, "utf8") : undefined;

if (process.argv.includes("--check")) {
  if (current !== output) {
    console.error(`${OUT_FILE} が locales/ と合っていません。npm run i18n:types で生成し直してください。`);
    process.exit(1);
  }
} else if (current !== output) {
  writeFileSync(OUT_FILE, output);
}
