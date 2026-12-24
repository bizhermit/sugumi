import { createHash } from "node:crypto";
import { globSync, mkdirSync, writeFileSync } from "node:fs";
import { build } from "esbuild";
import { dirname, join, relative, sep } from "node:path";
import type { AssetManifest } from "../src/web/assets.ts";
import { loadI18nFiles } from "./i18n-files.ts";

const OUT_DIR = "dist/public";
const MANIFEST_FILE = "dist/assets.json";

const entryPoints = globSync(["src/features/**/_client/*.{ts,css}", "src/components/**/_client/*.{ts,css}"]).map(
  (file) => {
    return {
      in: file,
      out: relative("src", file)
        .replace(/(^|\/)_client\//, "$1")
        .replace(/\.(ts|css)$/, ""),
    };
  },
);

// 検査に合格するまで`dist/public/`に出力しない。サーバーのコードを含むバンドルが配信されないようにする。
const result = await build({
  entryPoints,
  bundle: true,
  minify: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outdir: OUT_DIR,
  metafile: true,
  write: false,
  logLevel: "info",
});

const CLIENT_DIRECTORY = /(^|\/)_(?:client|shared)\//;
const violations = Object.keys(result.metafile.inputs).filter((input) => !CLIENT_DIRECTORY.test(input));

if (violations.length > 0) {
  console.error(`対象外のファイルがバンドルに含まれています:\n${violations.join("\n")}`);
  process.exit(1);
}

const i18nFiles = loadI18nFiles({ allowGaps: process.argv.includes("--allow-missing-locales") });

function digest(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex").slice(0, 16);
}

const bundles = result.outputFiles.map((file) => ({
  name: relative(OUT_DIR, file.path).split(sep).join("/"),
  contents: file.contents,
  version: digest(file.contents),
}));

const i18nResources = i18nFiles.map(({ file, messages }) => ({
  name: file.split(sep).join("/"),
  contents: JSON.stringify(messages),
}));

const i18nVersion = digest(
  i18nResources
    .map(({ name, contents }) => `${name}:${digest(contents)}`)
    .toSorted()
    .join("\n"),
);

const outputs = [...bundles, ...i18nResources.map(({ name, contents }) => ({ name, contents, version: i18nVersion }))];

const manifest: AssetManifest = {
  files: Object.fromEntries(outputs.map(({ name, version }) => [name, version])),
  i18nVersion,
};

for (const { name, contents } of outputs) {
  const path = join(OUT_DIR, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}
writeFileSync(MANIFEST_FILE, JSON.stringify(manifest));
