import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sessionLogFields } from "../../../../src/features/auth/session.ts";

describe("sessionLogFields", () => {
  it("セッションの`logId`とアカウントのIDを返却する", () => {
    const fields = sessionLogFields({
      token: "t".repeat(43),
      logId: "3278d755-2bb7-47ef-bab4-5cc87028130a",
      account: { id: 12, username: "user1", displayName: "ユーザー１" },
    });
    assert.deepEqual(fields, { sessionLogId: "3278d755-2bb7-47ef-bab4-5cc87028130a", sessionAccountId: 12 });
  });

  it("セッションがない場合は、フィールドのないオブジェクトを返却する", () => {
    assert.deepEqual(sessionLogFields(undefined), {});
  });
});
