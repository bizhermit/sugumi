import type { Html } from "#jsx/jsx-runtime";
import { formatIssue } from "../../lib/_shared/schema/message.ts";
import type { Issue } from "../../lib/_shared/schema/types.ts";
import type { HtmlElements } from "../../web/_shared/html-attributes.ts";
import { i18nSlot } from "../../web/i18n.ts";

type Props = {
  readonly req: Request;
  readonly issues: readonly Issue[] | undefined;
  readonly name?: string;
} & HtmlElements["div"];

/**
 * `issues`の内`path`が`name`と一致するものをメッセージにして表示する。該当がない場合も欄（空の`div`）は出力する。
 *
 * @param props.name 入力欄の名前。
 *   入れ子の項目は`.`で連結する。
 *   省略した場合はどの入力欄にも属さない（`path`が空の）issueを表示する。
 */
export function FormMessages({ req, issues, name = "", className, ...props }: Props): Html | null {
  const msgs = issues?.filter((issue) => issue.path.join(".") === name);
  const { $t } = i18nSlot.get(req);
  return (
    <div {...props} className={["_form-messages", className]} data-name={name}>
      {msgs?.map((issue) => (
        <span className="_form-message" data-type={issue.type}>
          {formatIssue(issue, $t)}
        </span>
      ))}
    </div>
  );
}
