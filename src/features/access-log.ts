import type { RequestEndInfo } from "../web/app.ts";
import { sessionLogFields, sessionSlot } from "./auth/session.ts";

/**
 * リクエストのアクセスログを出力する。
 * リクエストにセッションがある場合は、`sessionLogFields()`のフィールドも出力する。
 */
export function logAccess(info: RequestEndInfo): void {
  info.logger.record("access", null, {
    ...info.requestFields,
    status: info.status,
    completed: info.completed,
    durationMs: info.durationMs,
    remoteAddress: info.remoteAddress,
    ...sessionLogFields(info.findSlotValue(sessionSlot)),
  });
}
