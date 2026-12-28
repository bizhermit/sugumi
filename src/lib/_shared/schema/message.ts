import type { TranslateDynamic } from "../i18n.ts";
import type { Issue } from "./types.ts";

const DEFAULT_LABEL_KEY = "schema.label";

/**
 * issueをメッセージに変換する。
 * 文言は`issue.key`で取得して`issue.params`を挿入する。`{{label}}`にはスキーマの`label`をキーとして取得した文言を挿入する。`label`がない場合は`schema.label`の文言を使用する。
 */
export function formatIssue(issue: Issue, t: TranslateDynamic): string {
  const label = typeof issue.params.label === "string" ? issue.params.label : DEFAULT_LABEL_KEY;
  return t(issue.key, { ...issue.params, label: t(label) });
}
