import type { Issue } from "./types.ts";

export class SchemaError extends Error {
  readonly issues: Issue[];

  constructor(issues: Issue[]) {
    super(JSON.stringify(issues));
    this.name = "SchemaError";
    this.issues = issues;
  }
}

export type SuccessResult<T> = { readonly success: true; readonly data: T; readonly issues?: Issue[] };
export type FailureResult = { readonly success: false; readonly error: SchemaError };
export type ParseResult<T> = SuccessResult<T> | FailureResult;

export type FailureIssues = { readonly success: false; readonly issues: Issue[] };
export type InternalResult<T> = SuccessResult<T> | FailureIssues;

/**
 * パースの成功結果を生成する。
 *
 * @param issues 成功に付与する`warning`・`info`のissue。
 *   空の場合は`issues`を省略する。
 */
export function ok<T>(data: T, issues?: Issue[]): SuccessResult<T> {
  return issues != null && issues.length > 0 ? { success: true, data, issues } : { success: true, data };
}

/**
 * パースの失敗結果を生成する。
 * スキーマの内部（`_parse`）で使用する形。`parse()`・`safeParse()`が呼び出し側に返却する形とは異なる。
 */
export function fail(issues: Issue[]): FailureIssues {
  return { success: false, issues };
}

/**
 * 重大度が`error`のissueを1つでも含む場合は`true`、`warning`・`info`のみの場合は`false`を返却する。
 */
export function hasErrorSeverity(issues: Issue[]): boolean {
  return issues.some((issue) => issue.type === "error");
}
