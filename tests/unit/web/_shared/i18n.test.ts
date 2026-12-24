import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { i18nUrl } from "../../../../src/web/_shared/i18n.ts";

describe("i18nUrl", () => {
  it("addonを省略した場合は、addonなしの文言のURLを返却する", () => {
    assert.equal(i18nUrl("ja", undefined, "abc"), "/_assets/locales/ja.json?v=abc");
  });

  it("addonを指定した場合は、そのaddonの文言のURLを返却する", () => {
    assert.equal(i18nUrl("en", "form", "abc"), "/_assets/locales/en.form.json?v=abc");
  });
});
