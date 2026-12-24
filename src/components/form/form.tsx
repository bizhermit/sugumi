import { withAssets, type Html } from "#jsx/jsx-runtime";
import { asset } from "../../web/assets.ts";
import { CSRF_FIELD_NAME } from "../../web/_shared/csrf.ts";
import { csrfSlot } from "../../web/csrf.ts";
import type { HtmlElements } from "../../web/_shared/html-attributes.ts";

type Props = HtmlElements["form"] & {
  readonly req: Request;
};

const ASSETS = {
  styles: [asset(import.meta.resolve("./_client/form.css"))],
  scripts: [asset(import.meta.resolve("./_client/form.ts"))],
};

/**
 * `<form>`を出力する。`method="post"`の場合は、CSRFトークンの項目を出力する。
 * 併せて読み込むスクリプトが、送信中の再送信を防止する。ブラウザ標準の入力チェックも無効にする。
 */
export function Form({ req, className, children, ...props }: Props): Html {
  return withAssets(
    <form {...props} className={["_form", className]}>
      {props.method === "post" && <input type="hidden" name={CSRF_FIELD_NAME} value={csrfSlot.get(req)} />}
      {children}
    </form>,
    ASSETS,
  );
}
