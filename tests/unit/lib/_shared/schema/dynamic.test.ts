import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { $array } from "../../../../../src/lib/_shared/schema/array.ts";
import { $enum } from "../../../../../src/lib/_shared/schema/enum.ts";
import { $object } from "../../../../../src/lib/_shared/schema/object.ts";
import { $boolean, $date, $number, $string } from "../../../../../src/lib/_shared/schema/primitives.ts";
import type { Infer } from "../../../../../src/lib/_shared/schema/schema.ts";

// 値の型が意図せず拡大する（省略ありに変更される）退行をコンパイルで防止するための型。
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

const ctx = { path: [], values: { kind: "other" }, data: {} };
const refine = () => undefined;

describe("動的な制約", () => {
  const form = $object({
    kind: $enum(["email", "other"], { required: true }),
    detail: $string({ required: (c) => c.values.kind === "other" }),
  });

  it("`required`が関数の場合は、他の項目の入力で必須かどうかが決定される", () => {
    assert.deepEqual(form.parse({ kind: "email" }), { kind: "email" });
    const result = form.safeParse({ kind: "other" });
    assert.equal(result.success, false);
    assert.deepEqual(
      result.error.issues.map((issue) => [issue.path, issue.code]),
      [[["detail"], "required"]],
    );
  });

  it("関数が`undefined`を返却した場合は、その制約を適用しない", () => {
    const schema = $string({ maxLength: (c) => (c.data.strict ? 3 : undefined) });
    assert.equal(schema.parse("hello"), "hello");
    assert.equal(schema.safeParse("hello", { data: { strict: true } }).success, false);
  });

  it("`parse()`に指定した`data`を関数が取得する", () => {
    const schema = $number({ max: (c) => (typeof c.data.limit === "number" ? c.data.limit : undefined) });
    assert.equal(schema.safeParse(10, { data: { limit: 5 } }).success, false);
    assert.equal(schema.parse(10, { data: { limit: 20 } }), 10);
  });

  it("入れ子の中でも`values`はルートの入力のまま", () => {
    const schema = $object({
      plan: $string({ required: true }),
      profile: $object({ company: $string({ required: (c) => c.values.plan === "business" }) }),
    });
    assert.equal(schema.safeParse({ plan: "business", profile: {} }).success, false);
    assert.equal(schema.safeParse({ plan: "personal", profile: {} }).success, true);
  });

  it("配列の要素は`path`で自分の位置が判明するため、同じ要素の他の項目を参照可能", () => {
    const items = $array(
      $object({
        type: $enum(["free", "other"], { required: true }),
        note: $string({
          required: (c) => {
            const rows = c.values.items;
            const index = c.path[1];
            if (!Array.isArray(rows) || typeof index !== "number") return false;
            const row: unknown = rows[index];
            return typeof row === "object" && row !== null && "type" in row && row.type === "other";
          },
        }),
      }),
    );
    const schema = $object({ items });
    assert.equal(schema.safeParse({ items: [{ type: "free" }, { type: "other" }] }).success, false);
    assert.equal(schema.safeParse({ items: [{ type: "free" }, { type: "other", note: "x" }] }).success, true);
  });

  it("ルートの入力がオブジェクトでない場合は`values`が空", () => {
    const schema = $string({ required: (c) => Object.keys(c.values).length > 0 });
    assert.equal(schema.parse(undefined), undefined);
  });

  it("`refine`にも同じ`ctx`が指定される", () => {
    const schema = $string({
      required: true,
      refine: (value, c) => value === c.data.forbidden && { code: "forbidden" },
    });
    assert.equal(schema.safeParse("x", { data: { forbidden: "x" } }).success, false);
    assert.equal(schema.parse("x", { data: { forbidden: "y" } }), "x");
  });

  it("string・array・dateの制約も、関数で指定可能", () => {
    assert.equal($string({ length: () => 2 }).safeParse("abc").success, false);
    assert.equal($string({ pattern: () => /^a/ }).safeParse("b").success, false);
    assert.equal($array($string(), { maxLength: () => 1 }).safeParse(["a", "b"]).success, false);
    const today = Temporal.PlainDate.from("2026-01-10");
    assert.equal($date({ min: () => today }).safeParse("2026-01-01").success, false);
    assert.equal(
      $object({}, { required: (c) => c.data.strict === true }).safeParse(undefined, { data: { strict: true } }).success,
      false,
    );
  });

  it("関数が返却した`pattern`に`g`・`y`フラグがある場合は、`lastIndex`によって検証の成否が異なるため例外", () => {
    const schema = $string({ pattern: () => /^ab$/g });
    assert.throws(() => schema.safeParse("ab"), /g・yフラグ/);
  });

  it("`optional()`は`required`が動的なスキーマも任意にする", () => {
    const optional = $string({ required: () => true }).optional();
    assert.equal(optional.parse(undefined), undefined);
    assert.equal(optional.resolve(ctx), optional.options);
  });
});

describe("resolve", () => {
  it("動的な制約がない場合は、`options`そのものを返却する", () => {
    const schema = $string({ required: true, maxLength: 64 });
    assert.equal(schema.resolve(ctx), schema.options);
  });

  it("関数で指定した制約を今の入力で値に変換し、`refine`と`default`は関数のままにする", () => {
    const schema = $string({
      required: (c) => c.values.kind === "other",
      maxLength: 64,
      default: () => "x",
      refine,
    });
    const resolved = schema.resolve(ctx);
    assert.equal(resolved.required, true);
    assert.equal(resolved.maxLength, 64);
    assert.equal(typeof resolved.default, "function");
    assert.equal(resolved.refine, refine);
  });
});

describe("`options`の型", () => {
  it("指定した値は記述した通りの型で取得可能", () => {
    const base = $string({ required: true, maxLength: 64, label: "ユーザー" });
    assert.ok(true satisfies Equal<typeof base.options.maxLength, 64>);
    assert.ok(true satisfies Equal<typeof base.options.required, true>);
    assert.equal(base.options.maxLength, 64);
  });

  it("スプレッドで派生させた場合も、元の値の型が保持される", () => {
    const base = $string({ required: true, maxLength: 64, label: "ユーザー" });
    const derived = $string({ ...base.options, minLength: 1, label: "別名" });
    assert.ok(true satisfies Equal<typeof derived.options.maxLength, 64>);
    assert.ok(true satisfies Equal<typeof derived.options.minLength, 1>);
    assert.ok(true satisfies Equal<Infer<typeof derived>, string>);
    assert.equal(derived.options.label, "別名");
  });
});

describe("値の型", () => {
  it("`required`が関数の場合は省略ありの型にする", () => {
    const schema = $object({ detail: $string({ required: () => true }) }, { required: true });
    assert.ok(true satisfies Equal<Infer<typeof schema>, { detail: string | null | undefined }>);
  });

  it("`required: { nullable: true }`は、`null`のみ許容する", () => {
    const nullable = $string({ required: { nullable: true } });
    assert.ok(true satisfies Equal<Infer<typeof nullable>, string | null>);
  });

  it("booleanの`required: { disallowFalse: true }`は必須のまま", () => {
    const schema = $boolean({ required: { disallowFalse: true } });
    assert.ok(true satisfies Equal<Infer<typeof schema>, boolean>);
  });

  it("`pick`・`extend`・`partial`・`optional`で派生した場合も、必須のobjectは必須のまま", () => {
    const user = $object({ id: $number({ required: true }), name: $string({ required: true }) }, { required: true });
    assert.ok(true satisfies Equal<Infer<ReturnType<typeof user.pick<"id">>>, { id: number }>);
    assert.ok(
      true satisfies Equal<
        Infer<ReturnType<typeof user.partial>>,
        { id: number | null | undefined; name: string | null | undefined }
      >,
    );
    const extended = user.extend({ age: $number() });
    assert.ok(
      true satisfies Equal<Infer<typeof extended>, { id: number; name: string; age: number | null | undefined }>,
    );
    const nullable = $object({ id: $number({ required: true }) }, { required: { nullable: true } }).partial();
    assert.ok(true satisfies Equal<Infer<typeof nullable>, { id: number | null | undefined } | null>);
  });
});
