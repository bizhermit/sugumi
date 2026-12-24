import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

// `loadI18nFiles`はカレントディレクトリの`locales/`を読み込み、誤りがある場合はプロセスを終了する。そのため、呼び出すスクリプトを別のディレクトリで実行する。
const SCRIPT = fileURLToPath(new URL("../../../scripts/generate-i18n-types.ts", import.meta.url));

/**
 * @param locales `locales/`に配置するファイル。
 *   - キー: ファイルの名前
 *   - 値: ファイルの内容。文字列以外の場合は、JSONに変換して出力する。
 */
function run(t: TestContext, locales: Readonly<Record<string, unknown>>, ...args: string[]) {
  const cwd = mkdtempSync(join(tmpdir(), "i18n-files-"));
  t.after(() => {
    rmSync(cwd, { recursive: true, force: true });
  });
  mkdirSync(join(cwd, "locales"));
  mkdirSync(join(cwd, "src/lib/_shared"), { recursive: true });
  for (const [name, content] of Object.entries(locales)) {
    writeFileSync(join(cwd, "locales", name), typeof content === "string" ? content : JSON.stringify(content));
  }
  const { status, stderr } = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: "utf8" });
  return { status, stderr };
}

describe("`scripts/i18n-files.ts`: `generate-i18n-types.ts`から呼び出す`loadI18nFiles`", () => {
  it("誤りがない場合は何も出力せずに、終了コード0で終了する", (t) => {
    const result = run(t, {
      "ja.json": { title: "タイトル" },
      "en.json": { title: "Title" },
      "ja.form.json": { title: "フォーム" },
      "en.form.json": { title: "Form" },
    });

    assert.deepEqual(result, { status: 0, stderr: "" });
  });

  it("対応していない言語のファイルがある場合は、終了コード1で終了する", (t) => {
    const result = run(t, { "ja.json": {}, "en.json": {}, "fr.json": {} });

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /^言語リソースファイルが読み取れません:\n- locales\/fr\.json : 対応していない言語です。$/m,
    );
  });

  it("名前が規則に適合しないファイルがある場合は、終了コード1で終了する", (t) => {
    const result = run(t, { "ja.json": {}, "en.json": {}, "README.md": "" });

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /^- locales\/README\.md : ファイル名が<言語>\.json、<言語>\.<addon>\.jsonのどちらでもありません。$/m,
    );
  });

  it("JSONとして読み取り不可のファイルがある場合は、存在しないファイルとしては出力せずに終了コード1で終了する", (t) => {
    const result = run(t, { "ja.json": {}, "en.json": '{"title":' });

    assert.deepEqual(result, {
      status: 1,
      stderr: "言語リソースファイルが読み取れません:\n- locales/en.json : JSON形式ではありません。\n",
    });
  });

  it("文字列でない値がある場合は、終了コード1で終了する", (t) => {
    const result = run(t, { "ja.json": { count: 1 }, "en.json": { count: "1" } });

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /^言語リソースファイルが読み取れません:\n- locales\/ja\.json : キーと文字列の組ではありません。$/m,
    );
  });

  it("同じ言語で追加の言語リソースのキーとそれ以外のキーが重複した場合は、終了コード1で終了する", (t) => {
    const result = run(t, {
      "ja.json": { "form.title": "タイトル" },
      "en.json": { "form.title": "Title" },
      "ja.form.json": { title: "フォーム" },
      "en.form.json": { title: "Form" },
    });

    assert.deepEqual(result, {
      status: 1,
      stderr: [
        "言語リソースにキー重複があります:",
        "- form.title: locales/en.json, locales/en.form.json",
        "- form.title: locales/ja.json, locales/ja.form.json",
        "",
      ].join("\n"),
    });
  });

  it("片方の言語にのみキーがある場合は、終了コード1で終了する", (t) => {
    const result = run(t, { "ja.json": { title: "タイトル" }, "en.json": {} });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^言語リソースにキー不足があります:\n- title: locales\/en\.json$/m);
  });

  it("追加の言語リソースで片方の言語にのみキーがある場合は、ファイル中のキーを出力して終了コード1で終了する", (t) => {
    const result = run(t, { "ja.form.json": {}, "en.form.json": { title: "Form" } });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^言語リソースにキー不足があります:\n- title: locales\/ja\.form\.json$/m);
  });

  it("片方の言語にのみファイルがある場合は、終了コード1で終了する", (t) => {
    const result = run(t, { "ja.json": {}, "en.json": {}, "ja.form.json": {} });

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /^言語リソースファイルが読み取れません:\n- locales\/en\.form\.json : ファイルが存在しません。$/m,
    );
  });

  it("`--allow-missing-locales`を指定した場合は、言語間のファイルとキーの過不足がある場合も終了コード0で終了する", (t) => {
    const result = run(
      t,
      { "ja.json": { title: "タイトル" }, "en.json": {}, "ja.form.json": {} },
      "--allow-missing-locales",
    );

    assert.deepEqual(result, { status: 0, stderr: "" });
  });

  it("`--allow-missing-locales`を指定した場合も、キーの重複を検出して終了コード1で終了する", (t) => {
    const result = run(
      t,
      { "ja.json": { "form.title": "タイトル" }, "ja.form.json": { title: "フォーム" } },
      "--allow-missing-locales",
    );

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^- form\.title: locales\/ja\.json, locales\/ja\.form\.json$/m);
  });

  it("プレースホルダーが言語によって異なる場合も、終了コード0で終了する", (t) => {
    const result = run(t, {
      "ja.json": { greeting: "{{name}}さん、こんにちは" },
      "en.json": { greeting: "Hello" },
    });

    assert.deepEqual(result, { status: 0, stderr: "" });
  });
});
