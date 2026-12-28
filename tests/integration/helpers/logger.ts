import { createLogger, type Logger } from "../../../src/lib/logger.ts";

/**
 * 何も出力しないロガーを生成する。
 */
export function createTestLogger(): Logger {
  return createLogger({
    level: "error",
    format: "json",
    write: () => {
      // テストであるため出力しない。
    },
  });
}
