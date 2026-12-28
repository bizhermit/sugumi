import { toHalfWidth, toHyphen } from "./string.ts";

// `Number()`は`"0x10"`や`"1e3"`や`"Infinity"`も数値にするため、10進数のみを許容する。
// カンマは3桁ごとの桁区切りの位置のみ許容する。
const DECIMAL_PATTERN = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;

/**
 * 人が入力した10進数の文字列を数値に変換する。
 * 全角の数字と記号、ダッシュに見える文字のマイナス、前後の空白、3桁ごとのカンマを許容する。
 *
 * @returns 数値。
 *   10進数として解釈不可の場合は`undefined`。
 */
export function parseNumber(text: string): number | undefined {
  const normalized = toHyphen(toHalfWidth(text)).trim();
  if (!DECIMAL_PATTERN.test(normalized)) return undefined;
  return Number(normalized.replace(/,/g, ""));
}

/**
 * 画面に表示する数値の文字列（3桁ごとのカンマ区切り）に変換する。
 *
 * @param decimals 小数部の桁数。
 *   - 指定した場合: この桁数に四捨五入し、不足する桁は0で補完する。
 *   - 省略した場合: 小数第3位までに四捨五入する。
 */
export function formatNumber(value: number, decimals?: number): string {
  return value.toLocaleString(
    "ja-JP",
    decimals == null ? {} : { minimumFractionDigits: decimals, maximumFractionDigits: decimals },
  );
}
