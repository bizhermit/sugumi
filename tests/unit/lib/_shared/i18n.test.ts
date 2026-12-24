import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createI18n,
  localeFromAcceptLanguage,
  placeholderNames,
  toLocale,
  withAddonPrefix,
  type I18n,
  type I18nKeyOf,
} from "../../../../src/lib/_shared/i18n.ts";

describe("createI18n", () => {
  const { locale, $t: t } = createI18n("en", {
    hello: "Hello, {{name}}! {{name}} has {{count}} items.",
    plain: "Plain",
  });

  it("言語を保持する", () => {
    assert.equal(locale, "en");
  });

  it("`{{名前}}`を値で置換する", () => {
    assert.equal(t("hello", { name: "Alice", count: 0 }), "Hello, Alice! Alice has 0 items.");
  });

  it("値がない名前は置換せずに保持する", () => {
    assert.equal(t("hello", { name: null }), "Hello, {{name}}! {{name}} has {{count}} items.");
    assert.equal(t("hello"), "Hello, {{name}}! {{name}} has {{count}} items.");
  });

  it("文言がないキーはキーそのものを返却する", () => {
    assert.equal(t("missing", { name: "x" }), "missing");
  });

  it("プロトタイプ鎖の値を文言や値として取得しない", () => {
    assert.equal(t("constructor"), "constructor");
    assert.equal(createI18n("en", { key: "{{toString}}" }).$t("key", {}), "{{toString}}");
  });
});

describe("I18nKeyOf", () => {
  it("`t`が許容するキーをaddonなしの文言と指定したaddonの文言に制限する", () => {
    const { t }: I18n<I18nKeyOf<"form">> = createI18n("ja", {
      "schema.label": "この項目",
      "form.password.show": "表示",
    });
    assert.equal(t("schema.label"), "この項目");
    assert.equal(t("form.password.show"), "表示");
    // @ts-expect-error 指定していないaddonのキーは許容しない。
    assert.equal(t("auth.login.title"), "auth.login.title");
  });

  it("addonを指定しない場合は、addonなしの文言のみに制限する", () => {
    const { t }: I18n<I18nKeyOf<never>> = createI18n("ja", { "schema.label": "この項目" });
    assert.equal(t("schema.label"), "この項目");
    // @ts-expect-error addonのキーは許容しない。
    assert.equal(t("form.password.show"), "form.password.show");
  });
});

describe("withAddonPrefix", () => {
  it("キーにaddonの接頭辞を付与する", () => {
    assert.deepEqual(withAddonPrefix("auth", { hoge: "A", "login.title": "B" }), {
      "auth.hoge": "A",
      "auth.login.title": "B",
    });
  });
});

describe("placeholderNames", () => {
  it("`{{名前}}`の名前を重複も含めて、記述順に返却する", () => {
    assert.deepEqual(placeholderNames("{{a}}と{{b}}と{{a}}"), ["a", "b", "a"]);
    assert.deepEqual(placeholderNames("名前なし {single}"), []);
  });
});

describe("toLocale", () => {
  it("地域や大文字小文字の差異を無視して、対応している言語に変換する", () => {
    assert.equal(toLocale("ja"), "ja");
    assert.equal(toLocale("en-US"), "en");
    assert.equal(toLocale(" EN-gb "), "en");
  });

  it("対応していない言語は`undefined`", () => {
    assert.equal(toLocale("fr"), undefined);
    assert.equal(toLocale(""), undefined);
    assert.equal(toLocale("*"), undefined);
  });
});

describe("localeFromAcceptLanguage", () => {
  it("優先度が最も高い対応言語を選択する", () => {
    assert.equal(localeFromAcceptLanguage("fr-FR,fr;q=0.9,en-US;q=0.8,ja;q=0.7"), "en");
    assert.equal(localeFromAcceptLanguage("ja;q=0.5, en;q=0.9"), "en");
  });

  it("優先度が同じ場合は、先に記述されたものを選択する", () => {
    assert.equal(localeFromAcceptLanguage("en,ja"), "en");
    assert.equal(localeFromAcceptLanguage("ja,en"), "ja");
  });

  it("`q=0`の言語は選択しない", () => {
    assert.equal(localeFromAcceptLanguage("en;q=0, ja;q=0.1"), "ja");
    assert.equal(localeFromAcceptLanguage("en;q=0"), undefined);
  });

  it("優先度の指定は`q`が大文字の場合も解釈する", () => {
    assert.equal(localeFromAcceptLanguage("ja;Q=0.5, en;Q=0.9"), "en");
    assert.equal(localeFromAcceptLanguage("en;Q=0, ja"), "ja");
  });

  it("対応している言語がない場合は`undefined`", () => {
    assert.equal(localeFromAcceptLanguage(""), undefined);
    assert.equal(localeFromAcceptLanguage("fr,de;q=0.8"), undefined);
  });

  it("先頭の10件より後ろは解釈しない", () => {
    assert.equal(localeFromAcceptLanguage(`${"fr,".repeat(10)}en`), undefined);
  });
});
