import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveRemoteAddress } from "../../../src/web/remote-address.ts";

describe("resolveRemoteAddress", () => {
  it("プロキシを信頼しない場合は、接続元をそのまま使用する", () => {
    assert.equal(resolveRemoteAddress("203.0.113.9", "192.0.2.1", false), "192.0.2.1");
    assert.equal(resolveRemoteAddress("203.0.113.9", undefined, false), undefined);
  });

  it("プロキシを信頼する場合は、X-Forwarded-Forの右端を使用する", () => {
    assert.equal(resolveRemoteAddress("203.0.113.9", "10.0.0.1", true), "203.0.113.9");
    assert.equal(resolveRemoteAddress("198.51.100.1, 203.0.113.9 ", "10.0.0.1", true), "203.0.113.9");
  });

  it("プロキシを信頼する場合も、ヘッダーがないリクエストには接続元を使用する", () => {
    assert.equal(resolveRemoteAddress(undefined, "10.0.0.1", true), "10.0.0.1");
    assert.equal(resolveRemoteAddress(" ", "10.0.0.1", true), "10.0.0.1");
  });

  it("プロキシを信頼する場合も、X-Forwarded-Forの右端が空のリクエストには接続元を使用する", () => {
    assert.equal(resolveRemoteAddress("198.51.100.1, ", "10.0.0.1", true), "10.0.0.1");
  });

  it("IPv4射影アドレスは、IPv4の表記に変換する", () => {
    assert.equal(resolveRemoteAddress(undefined, "::ffff:192.0.2.1", false), "192.0.2.1");
    assert.equal(resolveRemoteAddress(undefined, "::FFFF:192.0.2.1", false), "192.0.2.1");
    assert.equal(resolveRemoteAddress("::ffff:192.0.2.1", "10.0.0.1", true), "192.0.2.1");
    assert.equal(resolveRemoteAddress(undefined, "2001:db8::1", false), "2001:db8::1");
  });
});
