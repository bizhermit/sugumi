import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

// loadI18nFilesはカレントディレクトリのlocales/を読み、誤りがあればプロセスを終えるため、呼び出すスクリプトを別のディレクトリで実行する。
const SCRIPT = fileURLToPath(new URL("../../../scripts/generate-i18n-types.ts", import.meta.url));

/**
 * @param locales キーはlocales/に置くファイルの名前。値が文字列ならそのまま、それ以外ならJSONにして書く。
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

describe("scripts/i18n-files.ts: loadI18nFiles（generate-i18n-types.tsから呼ぶ）", () => {
  it("誤りがなければ、何も出力せずに終了コード0で終える", (t) => {
    const result = run(t, {
      "ja.json": { title: "タイトル" },
      "en.json": { title: "Title" },
      "ja.form.json": { title: "フォーム" },
      "en.form.json": { title: "Form" },
    });

    assert.deepEqual(result, { status: 0, stderr: "" });
  });

  it("対応していない言語のファイルがあれば、終了コード1で終える", (t) => {
    const result = run(t, { "ja.json": {}, "en.json": {}, "fr.json": {} });

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /^言語リソースファイルが読み取れません:\n- locales\/fr\.json: 対応していない言語です$/m,
    );
  });

  it("名前が規則に合わないファイルがあれば、終了コード1で終える", (t) => {
    const result = run(t, { "ja.json": {}, "en.json": {}, "README.md": "" });

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /^- locales\/README\.md: ファイル名が <言語>\.json、<言語>\.<addon>\.json のどちらでもありません$/m,
    );
  });

  it("JSONとして読めないファイルがあれば、存在しないファイルとしては出さずに、終了コード1で終える", (t) => {
    const result = run(t, { "ja.json": {}, "en.json": '{"title":' });

    assert.deepEqual(result, {
      status: 1,
      stderr: "言語リソースファイルが読み取れません:\n- locales/en.json: JSON形式ではありません\n",
    });
  });

  it("文字列でない値があれば、終了コード1で終える", (t) => {
    const result = run(t, { "ja.json": { count: 1 }, "en.json": { count: "1" } });

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /^言語リソースファイルが読み取れません:\n- locales\/ja\.json: キーと文字列の組ではありません$/m,
    );
  });

  it("同じ言語で、追加の言語リソースのキーとそれ以外のキーが重なれば、終了コード1で終える", (t) => {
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
        "- `form.title`: locales/en.json, locales/en.form.json",
        "- `form.title`: locales/ja.json, locales/ja.form.json",
        "",
      ].join("\n"),
    });
  });

  it("片方の言語にだけキーがあれば、終了コード1で終える", (t) => {
    const result = run(t, { "ja.json": { title: "タイトル" }, "en.json": {} });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^言語リソースにキー不足があります:\n- `title`: locales\/en\.json$/m);
  });

  it("追加の言語リソースで片方の言語にだけキーがあれば、ファイル中のキーを出して終了コード1で終える", (t) => {
    const result = run(t, { "ja.form.json": {}, "en.form.json": { title: "Form" } });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^言語リソースにキー不足があります:\n- `title`: locales\/ja\.form\.json$/m);
  });

  it("片方の言語にだけファイルがあれば、終了コード1で終える", (t) => {
    const result = run(t, { "ja.json": {}, "en.json": {}, "ja.form.json": {} });

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /^言語リソースファイルが読み取れません:\n- locales\/en\.form\.json: ファイルが存在しません$/m,
    );
  });

  it("--allow-missing-localesを付けると、言語間のファイルとキーの過不足があっても終了コード0で終える", (t) => {
    const result = run(
      t,
      { "ja.json": { title: "タイトル" }, "en.json": {}, "ja.form.json": {} },
      "--allow-missing-locales",
    );

    assert.deepEqual(result, { status: 0, stderr: "" });
  });

  it("--allow-missing-localesを付けても、キーが重なれば終了コード1で終える", (t) => {
    const result = run(
      t,
      { "ja.json": { "form.title": "タイトル" }, "ja.form.json": { title: "フォーム" } },
      "--allow-missing-locales",
    );

    assert.equal(result.status, 1);
    assert.match(result.stderr, /^- `form\.title`: locales\/ja\.json, locales\/ja\.form\.json$/m);
  });

  it("プレースホルダーが言語によって違っても、終了コード0で終える", (t) => {
    const result = run(t, {
      "ja.json": { greeting: "{{name}}さん、こんにちは" },
      "en.json": { greeting: "Hello" },
    });

    assert.deepEqual(result, { status: 0, stderr: "" });
  });
});
