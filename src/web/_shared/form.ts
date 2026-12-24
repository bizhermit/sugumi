import { walk } from "../../lib/_shared/schema/introspect.ts";
import type { InferShape, ObjectOptions, ObjectSchema, Shape } from "../../lib/_shared/schema/object.ts";
import {
  BooleanSchema,
  DateSchema,
  DateTimeSchema,
  TimeSchema,
  disallowsFalse,
  NumberSchema,
  StringSchema,
} from "../../lib/_shared/schema/primitives.ts";
import {
  ConfigurableSchema,
  isRequired,
  type ParseOptions,
  type RequiredOption,
} from "../../lib/_shared/schema/schema.ts";
import type { Dynamic, Issue, ParseContext } from "../../lib/_shared/schema/types.ts";
import { toDateTimeInputValue, toTimeInputValue } from "../../lib/_shared/date.ts";
import { CSRF_FIELD_NAME } from "./csrf.ts";
import type { HtmlElements } from "./html-attributes.ts";

export type FormValues = Readonly<Record<string, string>>;

/**
 * - `issues`: スキーマが生成したものを重大度で抽出せずに全て含む。
 * - `ok`: `issues`に重大度`error`のものがない場合は`true`
 * - `values`: 再表示のための入力値
 */
export type FormResult<T> =
  | { readonly ok: true; readonly data: T; readonly issues: readonly Issue[] }
  | { readonly ok: false; readonly issues: readonly Issue[]; readonly values: FormValues };

// 代入（`target[key] = value`）では`key`が`__proto__`の場合に項目が追加されず、`target`のプロトタイプが変更される。
function setOwn(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
}

/**
 * フォームをスキーマオブジェクトに変換する。
 * 同じ名前の項目が複数あるか、スキーマでその項目が配列の場合は配列にする。それ以外は1つ目の値にする。
 * CSRFトークンの項目は除外する。
 */
export function formToObject<S extends Shape, O extends ObjectOptions<InferShape<S>>>(
  schema: ObjectSchema<S, O>,
  form: FormData,
): Record<string, unknown> {
  const arrayKeys = new Set(
    walk(schema)
      .filter((field) => field.path.length === 1 && field.typeName === "array")
      .map((field) => String(field.path[0])),
  );
  const values: Record<string, unknown> = {};
  for (const key of new Set(form.keys())) {
    if (key === CSRF_FIELD_NAME) continue;
    const all = form.getAll(key);
    setOwn(values, key, arrayKeys.has(key) || all.length > 1 ? all : all[0]);
  }
  return values;
}

/**
 * フォームをスキーマで検証する。
 *
 * @returns `ok`で区別する検証の状態。
 *   - `true`: 検証成功。`data`は検証後の値。
 *   - `false`: 検証失敗。`values`にはスキーマにある項目の内、値が文字列のもののみを設定する。
 */
export function validateForm<S extends Shape, O extends ObjectOptions<InferShape<S>>>(
  schema: ObjectSchema<S, O>,
  form: FormData,
  options: ParseOptions = {},
): FormResult<InferShape<S>> {
  const input = formToObject(schema, form);
  const result = schema.safeParse(input, options);
  if (result.success) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 入力は常にオブジェクトであるため。
    return { ok: true, data: result.data as InferShape<S>, issues: result.issues ?? [] };
  }
  const values: Record<string, string> = {};
  for (const key of Object.keys(schema.shape)) {
    const value = input[key];
    if (typeof value === "string") values[key] = value;
  }
  return { ok: false, issues: result.error.issues, values };
}

export type InputAttributes = Pick<
  HtmlElements["input"],
  "type" | "required" | "minlength" | "maxlength" | "min" | "max" | "step"
>;

/**
 * 動的な制約を決定するために指定する今のフォームの状態。
 * - `values`: `formToObject()`の戻り値
 * - `data`: `validateForm()`に指定するものと同じ付加情報
 */
export type InputAttributesCurrent = Pick<ParseOptions, "data"> & Pick<ParseContext, "values">;

// 今の状態がない場合は、動的な制約を属性にしない。描画時の値で設定した属性は、条件側の入力が変更された場合も保持されるため。
// JSが無効の場合は、保持された属性によりブラウザが正しい入力の送信を拒否する。
function staticValue<T>(value: Dynamic<T> | undefined): T | undefined {
  return typeof value === "function" ? undefined : value;
}

function requiredAttribute(required: Dynamic<RequiredOption> | undefined): Pick<InputAttributes, "required"> {
  return isRequired(staticValue(required)) ? { required: true } : {};
}

/**
 * スキーマの項目の制約を`<input>`の属性にして返却する。
 * 関数で指定した動的な制約は、`current`を指定した場合のみ属性にする。
 *
 * @param name スキーマの項目名。
 *   スキーマにない項目名の場合は、例外をスローする。
 */
export function inputAttributes<S extends Shape, O extends ObjectOptions<InferShape<S>>>(
  schema: ObjectSchema<S, O>,
  name: keyof S & string,
  current?: InputAttributesCurrent,
): InputAttributes {
  const field = schema.shape[name];
  if (field == null) {
    throw new Error(`スキーマに項目がありません: ${name}`);
  }
  const ctx: ParseContext | undefined =
    current == null ? undefined : { path: [name], values: current.values, data: current.data ?? {} };
  if (field instanceof StringSchema) {
    const o = ctx == null ? field.options : field.resolve(ctx);
    const minLength = staticValue(o.minLength);
    const maxLength = staticValue(o.maxLength);
    return {
      ...(o.type == null ? {} : { type: o.type }),
      ...requiredAttribute(o.required),
      ...(minLength == null ? {} : { minlength: minLength }),
      ...(maxLength == null ? {} : { maxlength: maxLength }),
    };
  }
  if (field instanceof NumberSchema) {
    const o = ctx == null ? field.options : field.resolve(ctx);
    const min = staticValue(o.min);
    const max = staticValue(o.max);
    return {
      type: "number",
      ...requiredAttribute(o.required),
      ...(min == null ? {} : { min }),
      ...(max == null ? {} : { max }),
      step: o.type === "int" ? 1 : o.decimals == null ? "any" : 10 ** -o.decimals,
    };
  }
  if (field instanceof DateSchema) {
    const o = ctx == null ? field.options : field.resolve(ctx);
    const min = staticValue(o.min);
    const max = staticValue(o.max);
    return {
      type: "date",
      ...requiredAttribute(o.required),
      ...(min == null ? {} : { min: min.toString() }),
      ...(max == null ? {} : { max: max.toString() }),
    };
  }
  if (field instanceof DateTimeSchema) {
    const o = ctx == null ? field.options : field.resolve(ctx);
    const min = staticValue(o.min);
    const max = staticValue(o.max);
    return {
      type: "datetime-local",
      ...requiredAttribute(o.required),
      ...(min == null ? {} : { min: toDateTimeInputValue(min.withTimeZone(field.timeZone)) }),
      ...(max == null ? {} : { max: toDateTimeInputValue(max.withTimeZone(field.timeZone)) }),
    };
  }
  if (field instanceof TimeSchema) {
    const o = ctx == null ? field.options : field.resolve(ctx);
    const min = staticValue(o.min);
    const max = staticValue(o.max);
    return {
      type: "time",
      ...requiredAttribute(o.required),
      ...(min == null ? {} : { min: toTimeInputValue(min) }),
      ...(max == null ? {} : { max: toTimeInputValue(max) }),
    };
  }
  if (field instanceof BooleanSchema) {
    const o = ctx == null ? field.options : field.resolve(ctx);
    // チェックボックスの`required`は「チェック済み」であるため、`false`も拒否する指定の場合のみ設定する。
    return disallowsFalse(staticValue(o.required)) ? { required: true } : {};
  }
  if (field instanceof ConfigurableSchema) {
    const o = ctx == null ? field.options : field.resolve(ctx);
    return requiredAttribute(o.required);
  }
  return {};
}
