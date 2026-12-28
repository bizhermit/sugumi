import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { logAccess } from "../../../src/features/access-log.ts";
import { sessionLogFields, sessionSlot, type Session } from "../../../src/features/auth/session.ts";
import { createLogger } from "../../../src/lib/logger.ts";

const SESSION: Session = {
  token: "t".repeat(43),
  logId: "3278d755-2bb7-47ef-bab4-5cc87028130a",
  account: { id: 12, username: "user1", displayName: "ユーザー１" },
};

const RECORD = {
  time: "2026-11-02T01:02:03.456Z",
  type: "access",
  method: "GET",
  path: "/home",
  query: ["a"],
  status: 200,
  completed: true,
  durationMs: 12.3,
  remoteAddress: "203.0.113.1",
};

function accessLog(request: Request): unknown {
  const lines: string[] = [];
  logAccess({
    logger: createLogger({
      level: "info",
      format: "json",
      write: (line) => lines.push(line),
      now: () => new Date(RECORD.time),
    }),
    findSlotValue: (slot) => slot.find(request),
    requestFields: { method: RECORD.method, path: RECORD.path, query: RECORD.query },
    remoteAddress: RECORD.remoteAddress,
    status: RECORD.status,
    completed: RECORD.completed,
    durationMs: RECORD.durationMs,
  });
  assert.equal(lines.length, 1);
  const record: unknown = JSON.parse(lines[0] ?? "");
  return record;
}

describe("logAccess", () => {
  it("リクエストの内容・ステータス・送信の完了・処理時間・接続元を、種別が`access`のレコードで出力する", () => {
    assert.deepEqual(accessLog(new Request("http://localhost/home")), RECORD);
  });

  it("リクエストのスロットにセッションがある場合は、セッションのフィールドも出力する", () => {
    const request = new Request("http://localhost/home");
    sessionSlot.set(request, SESSION);
    assert.deepEqual(accessLog(request), { ...RECORD, ...sessionLogFields(SESSION) });
  });
});
