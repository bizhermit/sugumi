import { inspect } from "node:util";
import type { LogFormat, LogLevel } from "./config.ts";

export type LogFields = Readonly<Record<string, unknown>>;

/**
 * レコードの種別。
 * - `app`: 障害や異常の調査に使用する記録
 * - `access`: リクエストごとの記録
 * - `audit`: 誰が何を実行したかの証跡
 */
export type LogType = "app" | "access" | "audit";

export interface Logger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  /**
   * レベルを持たない種別のレコードを出力する。
   *
   * @param message レコードのメッセージ。
   *   `null`の場合は`msg`を出力しない。
   */
  record(type: Exclude<LogType, "app">, message: string | null, fields?: LogFields): void;
  /**
   * 指定したフィールドを以降の全てのレコードに追加するロガーを生成する。
   *
   * ```
   * const child = logger.child({ requestId: 123 });
   * child.info("ログアウト", { action: "logout" });
   * // [INFO  ] 12:34:56.123 ログアウト
   * //                       - requestId: 123
   * //                       - action: 'logout'
   * ```
   */
  child(fields: LogFields): Logger;
}

export interface LoggerOptions {
  readonly level: LogLevel;
  /**
   * - `json`: 本番用に`docker logs`やCloudWatch Logsでフィールドを検索可能な形式で出力する。
   * - `pretty`: 開発用
   */
  readonly format: LogFormat;
  readonly write?: (line: string) => void;
  readonly now?: () => Date;
}

/**
 * レコードの種別と、種別が`app`の場合のレベル。
 */
type RecordKind = { readonly type: "app"; readonly level: LogLevel } | { readonly type: Exclude<LogType, "app"> };

interface SerializedError {
  name: string;
  message: string;
  stack?: string;
  cause?: unknown;
}

const LOG_LEVEL_ORDER = Object.freeze({
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
});

const TIME_NAME = "time";
const LEVEL_NAME = "level";
const TYPE_NAME = "type";
const MESSAGE_NAME = "msg";
const RESERVED_KEYS = new Set([TIME_NAME, LEVEL_NAME, TYPE_NAME, MESSAGE_NAME]);

// レベルと種別の名前のうち、最長の`access`の文字数。
const PRETTY_LABEL_WIDTH = 6;
const LOG_STACK_INDENT = " ".repeat("[LABEL ] HH:MM:SS.mmm ".length);
const PRETTY_CONTENT_LINE_PREFIX = `\n${LOG_STACK_INDENT}- `;

function serializeError(error: Error, depth = 0): SerializedError {
  const serialized: SerializedError = {
    name: error.name,
    message: error.message,
  };
  if (error.stack != null) {
    serialized.stack = error.stack;
  }
  if (error.cause != null && depth < 3) {
    if (error.cause instanceof Error) {
      serialized.cause = serializeError(error.cause, depth + 1);
    } else {
      serialized.cause = error.cause;
    }
  }
  return serialized;
}

function jsonReplacer(_key: string, value: unknown) {
  if (value instanceof Error) {
    return serializeError(value);
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  return value;
}

function renderJson(time: Date, kind: RecordKind, message: string | null, fields: LogFields): string {
  const fixed: Record<string, unknown> = {
    [TIME_NAME]: time.toISOString(),
    ...(kind.type === "app" ? { [LEVEL_NAME]: kind.level } : {}),
    [TYPE_NAME]: kind.type,
    ...(message == null ? {} : { [MESSAGE_NAME]: message }),
  };
  const record = { ...fixed };
  for (const [key, value] of Object.entries(fields)) {
    if (!RESERVED_KEYS.has(key)) {
      record[key] = value;
    }
  }
  try {
    return JSON.stringify(record, jsonReplacer);
  } catch (err) {
    const reason = err instanceof Error ? err.message : "unknown";
    return JSON.stringify({ ...fixed, logError: reason });
  }
}

function pad(n: number, width = 2) {
  return String(n).padStart(width, "0");
}

function formatLocalTime(time: Date) {
  return `${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}.${pad(time.getMilliseconds(), 3)}`;
}

function formatStack(error: Error, depth = 0): string {
  const stack = (error.stack ?? `${error.name}: ${error.message}`)
    .split("\n")
    .map((line) => LOG_STACK_INDENT + line)
    .join("\n");
  if (error.cause instanceof Error && depth < 3) {
    return `${stack}\n${LOG_STACK_INDENT}caused by:\n${formatStack(error.cause, depth + 1)}`;
  }
  return stack;
}

function renderPretty(time: Date, kind: RecordKind, message: string | null, fields: LogFields): string {
  const parts: string[] = [];
  const stacks: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (RESERVED_KEYS.has(key)) continue;
    if (value instanceof Error) {
      parts.push(`${key}: ${value.name}: ${value.message}`);
      stacks.push(formatStack(value));
    } else {
      parts.push(`${key}: ${inspect(value, { depth: 4, breakLength: Infinity })}`);
    }
  }
  // 種別をレベルと見分けるために、括弧の形と大文字・小文字を変更する。
  const label =
    kind.type === "app"
      ? `[${kind.level.toUpperCase().padEnd(PRETTY_LABEL_WIDTH)}]`
      : `(${kind.type.padEnd(PRETTY_LABEL_WIDTH)})`;
  const stamp = `${label} ${formatLocalTime(time)}`;
  const head = message == null ? stamp : `${stamp} ${message}`;
  const line =
    parts.length === 0 ? head : `${head}${PRETTY_CONTENT_LINE_PREFIX}${parts.join(PRETTY_CONTENT_LINE_PREFIX)}`;
  return stacks.length === 0 ? line : `${line}\n${stacks.join("\n")}`;
}

/**
 * ロガーを生成する。
 * - `debug()`・`info()`・`warn()`・`error()`: 種別が`app`のレコードを出力する。
 *   `options.level`より低いレベルのレコードは出力しない。
 * - `record()`: 指定した種別のレコードを、`options.level`に関係なく出力する。
 *
 * 名前が`time`・`level`・`type`・`msg`のフィールドは、レコード自身の値に使用する名前であるため出力しない。
 *
 * @param options.write 1レコード分の文字列の出力先。
 *   省略した場合は標準出力に1行ずつ出力する。
 * @param options.now レコードに付与する時刻の取得元。
 *   省略した場合は現在時刻を使用する。
 */
export function createLogger(options: LoggerOptions): Logger {
  const threshold = LOG_LEVEL_ORDER[options.level];
  const write = options.write ?? ((line: string) => process.stdout.write(`${line}\n`));
  const now = options.now ?? (() => new Date());
  const render = options.format === "json" ? renderJson : renderPretty;

  function build(bound: LogFields): Logger {
    const output = (kind: RecordKind, message: string | null, fields?: LogFields) => {
      write(render(now(), kind, message, { ...bound, ...fields }));
    };
    const log = (level: LogLevel, message: string, fields?: LogFields) => {
      if (LOG_LEVEL_ORDER[level] < threshold) return;
      output({ type: "app", level }, message, fields);
    };
    return {
      debug: (message, fields) => log("debug", message, fields),
      info: (message, fields) => log("info", message, fields),
      warn: (message, fields) => log("warn", message, fields),
      error: (message, fields) => log("error", message, fields),
      // レベルの設定で証跡が欠落しないよう、レベルによる抑制の対象にしない。
      record: (type, message, fields) => output({ type }, message, fields),
      child: (fields) => build({ ...bound, ...fields }),
    } satisfies Logger;
  }

  return build({});
}
