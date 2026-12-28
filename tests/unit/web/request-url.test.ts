import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseRequestUrl } from "../../../src/web/request-url.ts";

describe("parseRequestUrl", () => {
  it("`/`で始まるパスとクエリは、`pathname`と`search`に分割して返却する", () => {
    const cases = [
      { target: "/", pathname: "/", search: "" },
      { target: "/login", pathname: "/login", search: "" },
      { target: "/login?to=%2Fhome&x=1", pathname: "/login", search: "?to=%2Fhome&x=1" },
      { target: "/a?b=%23", pathname: "/a", search: "?b=%23" },
      { target: "/a%zz", pathname: "/a%zz", search: "" },
      { target: "/a//b", pathname: "/a//b", search: "" },
      { target: "/a%5Cb", pathname: "/a%5Cb", search: "" },
      { target: "/a?b=//host/path", pathname: "/a", search: "?b=//host/path" },
      { target: "/a?b=\\c", pathname: "/a", search: "?b=\\c" },
    ];
    for (const { target, pathname, search } of cases) {
      const url = parseRequestUrl(target);
      assert.equal(url?.pathname, pathname, target);
      assert.equal(url?.search, search, target);
    }
  });

  it("`.`と`..`は除去して返却する", () => {
    assert.equal(parseRequestUrl("/a/../b")?.pathname, "/b");
    assert.equal(parseRequestUrl("/%2e%2e/b")?.pathname, "/b");
    assert.equal(parseRequestUrl("/login/.")?.pathname, "/login/");
  });

  it("`/`で始まらない場合は`undefined`を返却する", () => {
    for (const target of ["", "*", "login", "?x=1", "\\\\host", "http://host/path", "https://host:8443/path?x=1"]) {
      assert.equal(parseRequestUrl(target), undefined, target);
    }
  });

  it("`//`で始まる場合は`undefined`を返却する", () => {
    for (const target of ["//", "///", "//host", "//host/path", "//localhost/login", "//?x=1"]) {
      assert.equal(parseRequestUrl(target), undefined, target);
    }
  });

  it("パスに`\\`を含む場合は`undefined`を返却する", () => {
    for (const target of ["/\\host", "/\\\\host/path", "/a\\b", "/a/b\\", "/a\\b?c=1"]) {
      assert.equal(parseRequestUrl(target), undefined, target);
    }
  });

  it("`#`を含む場合は`undefined`を返却する", () => {
    for (const target of ["/a#b", "/#", "/a?b#c", "/a?b=1#"]) {
      assert.equal(parseRequestUrl(target), undefined, target);
    }
  });

  it("表示可能なASCII以外の文字を含む場合は、`undefined`を返却する", () => {
    for (const target of [
      "/\t/host/path",
      "/\n/host/path",
      "/\r/host/path",
      "/a b",
      "/a\0b",
      "/a\x7fb",
      "/café",
      "/a ",
    ]) {
      assert.equal(parseRequestUrl(target), undefined, JSON.stringify(target));
    }
  });

  it("解析不可のURLの場合も例外をスローしない", () => {
    assert.equal(parseRequestUrl("http://["), undefined);
  });
});
