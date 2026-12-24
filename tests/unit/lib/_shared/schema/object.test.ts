import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { $array } from "../../../../../src/lib/_shared/schema/array.ts";
import { $enum } from "../../../../../src/lib/_shared/schema/enum.ts";
import { $object } from "../../../../../src/lib/_shared/schema/object.ts";
import { $boolean, $number, $string } from "../../../../../src/lib/_shared/schema/primitives.ts";
import type { Infer } from "../../../../../src/lib/_shared/schema/schema.ts";
import type { UnknownKeysHandler } from "../../../../../src/lib/_shared/schema/types.ts";
import { $union } from "../../../../../src/lib/_shared/schema/union.ts";

describe("object", () => {
  const user = $object(
    {
      id: $number({ required: true, type: "int" }),
      name: $string({ required: true, minLength: 1 }),
      email: $string({ type: "email" }),
    },
    { required: true },
  );

  type User = Infer<typeof user>;

  it("形式が適合するオブジェクトを許容する", () => {
    const parsed: User = user.parse({ id: 1, name: "Alice", email: "a@b.com" });
    assert.deepEqual(parsed, { id: 1, name: "Alice", email: "a@b.com" });
  });

  it("任意の項目は省略可能", () => {
    assert.deepEqual(user.parse({ id: 1, name: "Alice" }), { id: 1, name: "Alice" });
  });

  it("`shape`にないキーは除外する", () => {
    assert.deepEqual(user.parse({ id: 1, name: "Alice", _csrf: "x" }), { id: 1, name: "Alice" });
  });

  it("プロトタイプのプロパティ名と同じ項目名も、入力にない場合はないものとして処理する", () => {
    const schema = $object({ constructor: $string(), toString: $string({ required: true }) }, { required: true });
    assert.deepEqual(schema.parse({ constructor: "x", toString: "y" }), { constructor: "x", toString: "y" });
    const result = schema.safeParse({});
    assert.ok(!result.success);
    assert.deepEqual(
      result.error.issues.map((issue) => issue.path),
      [["toString"]],
    );
  });

  it("全ての不正な項目のissueを`path`付きで収集する", () => {
    const result = user.safeParse({ id: "x", name: "" });
    assert.ok(!result.success);
    const paths = new Set(result.error.issues.map((issue) => issue.path.join(".")));
    assert.ok(paths.has("id"));
    assert.ok(paths.has("name"));
  });

  it("`extend`・`pick`・`omit`", () => {
    const withRole = user.extend({ role: $enum(["admin", "user"], { required: true }) });
    assert.deepEqual(withRole.parse({ id: 1, name: "A", role: "admin" }), { id: 1, name: "A", role: "admin" });

    const idOnly = user.pick(["id"]);
    assert.deepEqual(idOnly.parse({ id: 5 }), { id: 5 });

    const withoutEmail = user.omit(["email"]);
    assert.deepEqual(withoutEmail.parse({ id: 1, name: "A" }), { id: 1, name: "A" });
  });

  it("`extend`・`pick`・`omit`・`partial`はobject自身の`required`・`label`を継承し、`refine`と`default`は継承しない", () => {
    const base = $object(
      { id: $number({ required: true }), name: $string() },
      { required: true, label: "ユーザー", refine: () => ({ code: "never_ok" }), default: { id: 0, name: "" } },
    );
    const picked = base.pick(["id"]);
    const result = picked.safeParse(undefined);
    assert.ok(!result.success);
    assert.deepEqual(result.error.issues[0]?.params, { label: "ユーザー" });
    assert.deepEqual(picked.parse({ id: 1 }), { id: 1 });
    assert.deepEqual(base.partial().options, { required: true, label: "ユーザー" });
  });

  it("`refine`のissueに`path`を指定した場合は、その項目のエラーとして返却する", () => {
    const pair = $object(
      { password: $string({ required: true }), confirm: $string({ required: true }) },
      { refine: (value) => value.password !== value.confirm && { code: "mismatch", path: ["confirm"] } },
    );
    assert.deepEqual(pair.parse({ password: "a", confirm: "a" }), { password: "a", confirm: "a" });
    const result = pair.safeParse({ password: "a", confirm: "b" });
    assert.ok(!result.success);
    assert.deepEqual(
      result.error.issues.map((issue) => [issue.code, issue.path]),
      [["mismatch", ["confirm"]]],
    );
  });

  it("`partial()`で任意にしたbooleanは、`disallowFalse`も適用されない", () => {
    const patch = $object({ agree: $boolean({ required: { disallowFalse: true } }) }).partial();
    assert.deepEqual(patch.parse({}), {});
    assert.deepEqual(patch.parse({ agree: false }), { agree: false });
  });

  it("`partial()`は全ての項目を任意にして`default`を削除し、型固有の制約は保持する", () => {
    const creation = $object({
      id: $number({ required: true, type: "int" }),
      name: $string({ required: true, minLength: 1, default: "anon" }),
      note: $string({ required: { nullable: true } }),
    });

    const patch = creation.partial();

    assert.deepEqual(patch.parse({}), {});
    assert.deepEqual(patch.parse({ id: 1 }), { id: 1 });
    assert.deepEqual(patch.parse({ note: null }), { note: null });
    assert.equal(patch.safeParse({ id: 1.5 }).success, false);
  });

  it("`deepPartial()`は、入れ子のobjectの項目も任意にする", () => {
    const creation = $object({
      id: $number({ required: true, type: "int" }),
      address: $object(
        {
          city: $string({ required: true }),
          zip: $string({ required: true }),
        },
        { required: true },
      ),
    });

    const patch = creation.deepPartial();

    assert.deepEqual(patch.parse({}), {});
    assert.deepEqual(patch.parse({ address: {} }), { address: {} });
    assert.deepEqual(patch.parse({ address: { city: "Tokyo" } }), { address: { city: "Tokyo" } });
  });
});

describe("array", () => {
  it("要素のスキーマで配列を検証する", () => {
    const schema = $array($number({ required: true }), { required: true });
    assert.deepEqual(schema.parse([1, 2, 3]), [1, 2, 3]);
  });

  it("issueの`path`に要素の添字が設定される", () => {
    const schema = $array($number({ required: true }), { required: true });
    const result = schema.safeParse([1, "x", 3]);
    assert.ok(!result.success);
    assert.deepEqual(result.error.issues[0]?.path, [1]);
  });

  it("`minLength`・`maxLength`", () => {
    const schema = $array($number({ required: true }), { required: true, minLength: 2, maxLength: 3 });
    assert.equal(schema.safeParse([1]).success, false);
    assert.equal(schema.safeParse([1, 2, 3, 4]).success, false);
    assert.equal(schema.safeParse([1, 2]).success, true);
  });
});

describe("union", () => {
  it("候補のどれかが空文字を許容する場合は、空文字を`null`にせず候補で検証する", () => {
    const schema = $union([$number({ required: true }), $string({ required: true, allowEmpty: true })]);
    assert.equal(schema.parse(""), "");
    assert.equal($union([$number({ required: true }), $string({ required: true })]).parse(""), null);
  });

  it("候補のいずれかに適合した場合は許容する", () => {
    const schema = $union([$string({ required: true }), $number({ required: true })], { required: true });
    assert.equal(schema.parse("hi"), "hi");
    // stringを先に検証するため、数値を文字列にして許容する。
    assert.equal(schema.parse(42), "42");
  });

  it("先の候補が`strict`の場合は数値を文字列に変換せず、失敗するため次の候補（number）が42のまま許容する", () => {
    const schema = $union([$string({ required: true, strict: true }), $number({ required: true })], {
      required: true,
    });
    assert.equal(schema.parse(42), 42);
  });

  it("どの候補にも適合しない場合は拒否する", () => {
    const schema = $union([$string({ required: true }), $number({ required: true })], { required: true });
    assert.equal(schema.safeParse({}).success, false);
  });
});

describe("object: unknownKey", () => {
  it("指定がない場合は未知の項目を除外するのみでissueを生成しない", () => {
    assert.deepEqual($object({ id: $number() }).safeParse({ id: 1, extra: "x" }), { success: true, data: { id: 1 } });
  });

  it("`warning`の場合は失敗にしない", () => {
    const schema = $object({ user: $object({ id: $number() }, { unknownKey: "warning" }) });
    const result = schema.safeParse({ user: { id: 1, a: "x", b: "y" } });
    assert.ok(result.success);
    assert.deepEqual(result.data, { user: { id: 1 } });
  });

  it("`warning`の場合は未知の項目ごとのissueをオブジェクト自身の`path`で返却する", () => {
    const schema = $object({ user: $object({ id: $number() }, { unknownKey: "warning" }) });
    const result = schema.safeParse({ user: { id: 1, a: "x", b: "y" } });
    assert.ok(result.success);
    assert.deepEqual(
      result.issues?.map((issue) => [issue.type, issue.code, issue.path.join("."), issue.params.key]),
      [
        ["warning", "unknown_key", "user", "a"],
        ["warning", "unknown_key", "user", "b"],
      ],
    );
  });

  it("`error`の場合は未知の項目があるオブジェクトを失敗にする", () => {
    const schema = $object({ id: $number() }, { unknownKey: "error" });
    assert.equal(schema.safeParse({ id: 1 }).success, true);
    const result = schema.safeParse({ id: 1, extra: "x" });
    assert.ok(!result.success);
    assert.deepEqual(
      result.error.issues.map((issue) => [issue.type, issue.code, issue.params.key]),
      [["error", "unknown_key", "extra"]],
    );
  });

  it("子のオブジェクトと配列の要素は自身の指定がある場合も、親のオブジェクトの指定を継承する", () => {
    const item = $object({ id: $number() }, { unknownKey: "error" });
    const schema = $object({ item, items: $array(item) }, { unknownKey: "info" });
    const result = schema.safeParse({ item: { id: 1, a: "x" }, items: [{ id: 2 }, { id: 3, b: "y" }] });
    assert.ok(result.success);
    assert.deepEqual(
      result.issues?.map((issue) => [issue.type, issue.path.join("."), issue.params.key]),
      [
        ["info", "item", "a"],
        ["info", "items.1", "b"],
      ],
    );
  });

  it("子のオブジェクトは`error`を指定している場合も、親のオブジェクトの`false`を継承してissueを生成しない", () => {
    const item = $object({ id: $number() }, { unknownKey: "error" });
    const schema = $object({ item }, { unknownKey: false });
    assert.deepEqual(schema.safeParse({ item: { id: 1, a: "x" } }), { success: true, data: { item: { id: 1 } } });
  });

  it("親のオブジェクトに指定がない場合は、子のオブジェクトが自身の指定を使用する", () => {
    const schema = $object({ item: $object({ id: $number() }, { unknownKey: "error" }) });
    const result = schema.safeParse({ extra: "x", item: { id: 1, a: "x" } });
    assert.ok(!result.success);
    assert.deepEqual(
      result.error.issues.map((issue) => [issue.path.join("."), issue.params.key]),
      [["item", "a"]],
    );
  });

  it("`extend`で派生したスキーマも指定を継承する", () => {
    const schema = $object({ id: $number() }, { unknownKey: "error" }).extend({ name: $string() });
    assert.equal(schema.safeParse({ id: 1, name: "A" }).success, true);
    assert.equal(schema.safeParse({ id: 1, extra: "x" }).success, false);
  });
});

describe("object: onUnknownKeys", () => {
  type Received = [path: string, keys: readonly string[]];

  function receiveTo(received: Received[]): UnknownKeysHandler {
    return (path, keys) => void received.push([path.join("."), keys]);
  }

  it("スキーマに`unknownKey`の指定がない場合も、未知の項目があったオブジェクトごとに項目名を一括で通知する", () => {
    const item = $object({ id: $number() });
    const schema = $object({ item, items: $array(item) });
    const received: Received[] = [];
    const result = schema.safeParse(
      { item: { id: 1, a: "x", b: "y" }, items: [{ id: 2 }, { id: 3, c: "z" }], d: "w" },
      { onUnknownKeys: receiveTo(received) },
    );
    assert.deepEqual(result, { success: true, data: { item: { id: 1 }, items: [{ id: 2 }, { id: 3 }] } });
    assert.deepEqual(received, [
      ["item", ["a", "b"]],
      ["items.1", ["c"]],
      ["", ["d"]],
    ]);
  });

  it("未知の項目がない場合は呼び出さない", () => {
    const received: Received[] = [];
    $object({ id: $number() }).parse({ id: 1 }, { onUnknownKeys: receiveTo(received) });
    assert.deepEqual(received, []);
  });

  it("検証に失敗した場合も、未知の項目名を通知する", () => {
    const received: Received[] = [];
    const schema = $object({ id: $number({ required: true }) });
    assert.equal(schema.safeParse({ extra: "x" }, { onUnknownKeys: receiveTo(received) }).success, false);
    assert.deepEqual(received, [["", ["extra"]]]);
  });

  it("`unknownKey`が`false`の場合も、未知の項目名を通知する", () => {
    const received: Received[] = [];
    $object({ id: $number() }, { unknownKey: false }).parse({ extra: "x" }, { onUnknownKeys: receiveTo(received) });
    assert.deepEqual(received, [["", ["extra"]]]);
  });

  it("unionでは適合した候補が検出した未知の項目名のみを通知する", () => {
    const schema = $union([
      $object({ kind: $enum(["a"], { required: true }), x: $string() }, { required: true }),
      $object({ kind: $enum(["b"], { required: true }), y: $string() }, { required: true }),
    ]);
    const received: Received[] = [];
    assert.deepEqual(schema.parse({ kind: "b", y: "1", z: "2" }, { onUnknownKeys: receiveTo(received) }), {
      kind: "b",
      y: "1",
    });
    assert.deepEqual(received, [["", ["z"]]]);
  });

  it("unionでどの候補にも適合しない場合は、未知の項目名を通知しない", () => {
    const schema = $union([$object({ id: $number({ required: true }) }, { required: true })]);
    const received: Received[] = [];
    assert.equal(schema.safeParse({ extra: "x" }, { onUnknownKeys: receiveTo(received) }).success, false);
    assert.deepEqual(received, []);
  });
});
