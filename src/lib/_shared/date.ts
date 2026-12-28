/*
 * 日付と時刻はTemporalの次の型で処理する。
 * - `ZonedDateTime`: 日時
 * - `PlainDate`: 日付のみ
 * - `PlainTime`: 時刻のみ
 * Safariの安定版がTemporalに未対応であるため（2026-11時点）、計算と整形はサーバーのみで実行する。
 * ブラウザには文字列を送信する。
 */

let appTimeZone = "Asia/Tokyo";

/**
 * アプリのタイムゾーン（IANAのID）を返却する。`setAppTimeZone()`で変更するまでは、`Asia/Tokyo`を返却する。
 */
export function getAppTimeZone(): string {
  return appTimeZone;
}

/**
 * `timeZone`がタイムゾーンとして使用不可の場合は例外（`RangeError`）をスローする。IANAのID（`Asia/Tokyo`等）の他UTCからのオフセット（`+09:00`等）も許容する。
 */
export function assertTimeZone(timeZone: string): void {
  Temporal.Now.zonedDateTimeISO(timeZone);
}

/**
 * アプリのタイムゾーンを変更する。このモジュールの関数と日時のスキーマが、既定のタイムゾーンとして使用する。
 * `timeZone`が不正な場合は、例外をスローして変更しない。
 */
export function setAppTimeZone(timeZone: string): void {
  assertTimeZone(timeZone);
  appTimeZone = timeZone;
}

/**
 * アプリのタイムゾーンでの今日の日付を返却する。
 */
export function today(): Temporal.PlainDate {
  return Temporal.Now.plainDateISO(appTimeZone);
}

/**
 * アプリのタイムゾーンでの現在の日時を返却する。
 */
export function now(): Temporal.ZonedDateTime {
  return Temporal.Now.zonedDateTimeISO(appTimeZone);
}

/**
 * `Date`を同じ瞬間の`timeZone`の日時に変換する。
 *
 * @param timeZone タイムゾーンのID（`Asia/Tokyo`等）。
 *   省略した場合はアプリのタイムゾーン。
 */
export function fromDate(date: Date, timeZone: string = appTimeZone): Temporal.ZonedDateTime {
  return Temporal.Instant.fromEpochMilliseconds(date.getTime()).toZonedDateTimeISO(timeZone);
}

/**
 * 日時を同じ瞬間の`Date`に変換する。ミリ秒より細かい部分は切り捨てる。
 */
export function toDate(dateTime: Temporal.ZonedDateTime): Date {
  return new Date(dateTime.epochMilliseconds);
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::[0-5]\d(?:\.\d{1,3})?)?$/;
const OFFSET_PATTERN = /(?:Z|[+-]\d{2}:\d{2})$/;
const TIME_PATTERN = /^\d{2}:\d{2}(?::[0-5]\d(?:\.\d{1,3})?)?$/;

/**
 * `YYYY-MM-DD`の文字列を日付に変換する。
 *
 * @returns 日付。
 *   形式が異なるか、存在しない日付（2月30日等）の場合は`undefined`。
 */
export function parseDate(text: string): Temporal.PlainDate | undefined {
  if (!DATE_PATTERN.test(text)) return undefined;
  try {
    return Temporal.PlainDate.from(text, { overflow: "reject" });
  } catch {
    return undefined;
  }
}

/**
 * 日時の文字列を`timeZone`の日時に変換する。
 * - `YYYY-MM-DDTHH:mm`: `timeZone`での日時として解釈する。秒と小数3桁までの秒は任意。
 * - 末尾に`Z`か`+09:00`の形のオフセットを指定したもの: その瞬間を`timeZone`の日時に変換する。
 *
 * @param timeZone タイムゾーンのID（`Asia/Tokyo`等）。
 *   省略した場合はアプリのタイムゾーン。
 * @returns `timeZone`の日時。
 *   形式が異なるか、存在しない日付や時刻（2月30日、25時等）の場合は`undefined`。
 *   夏時間の切り替えで存在しない時刻は、`undefined`にせず補正して返却する。
 */
export function parseDateTime(text: string, timeZone: string = appTimeZone): Temporal.ZonedDateTime | undefined {
  try {
    if (DATE_TIME_PATTERN.test(text)) {
      // 夏時間で存在しない時刻や2回ある時刻は、Temporalの既定（`compatible`）で補正する。
      return Temporal.PlainDateTime.from(text, { overflow: "reject" }).toZonedDateTime(timeZone);
    }
    if (DATE_TIME_PATTERN.test(text.replace(OFFSET_PATTERN, ""))) {
      return Temporal.Instant.from(text).toZonedDateTimeISO(timeZone);
    }
  } catch {
    // 存在しない日時は形式が異なるものと同じく`undefined`を返却する。
  }
  return undefined;
}

/**
 * `HH:mm`の文字列を時刻に変換する。秒と小数3桁までの秒は任意。
 *
 * @returns 日付なしの時刻。
 *   形式が異なるか、存在しない時刻の場合は`undefined`。
 */
export function parseTime(text: string): Temporal.PlainTime | undefined {
  if (!TIME_PATTERN.test(text)) return undefined;
  try {
    return Temporal.PlainTime.from(text, { overflow: "reject" });
  } catch {
    return undefined;
  }
}

/**
 * `<input type="date">`の`value`に設定する文字列（`YYYY-MM-DD`）に変換する。
 */
export function toDateInputValue(date: Temporal.PlainDate): string {
  return date.toString();
}

/**
 * `<input type="datetime-local">`の`value`に設定する文字列（`YYYY-MM-DDTHH:mm`）に変換する。秒以下は切り捨てる。タイムゾーンは除外する。
 */
export function toDateTimeInputValue(dateTime: Temporal.ZonedDateTime): string {
  return dateTime.toPlainDateTime().toString({ smallestUnit: "minute" });
}

/**
 * `<input type="time">`の`value`に設定する文字列（`HH:mm`）に変換する。秒以下は切り捨てる。
 */
export function toTimeInputValue(time: Temporal.PlainTime): string {
  return time.toString({ smallestUnit: "minute" });
}

/**
 * 画面に表示する日付の文字列（`2024/01/05`の形）に変換する。
 */
export function formatDate(date: Temporal.PlainDate): string {
  return date.toLocaleString("ja-JP", { dateStyle: "medium" });
}

/**
 * 画面に表示する日時の文字列（`2024/01/05 9:30`の形）に変換する。タイムゾーンは表示しない。
 */
export function formatDateTime(dateTime: Temporal.ZonedDateTime): string {
  return dateTime.toLocaleString("ja-JP", { dateStyle: "medium", timeStyle: "short" });
}

/**
 * 画面に表示する時刻の文字列（`9:30`の形）に変換する。
 */
export function formatTime(time: Temporal.PlainTime): string {
  return time.toLocaleString("ja-JP", { timeStyle: "short" });
}
