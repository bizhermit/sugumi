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

  it("形の合うオブジェクトを受け付ける", () => {
    const parsed: User = user.parse({ id: 1, name: "Alice", email: "a@b.com" });
    assert.deepEqual(parsed, { id: 1, name: "Alice", email: "a@b.com" });
  });

  it("任意のフィールドは省略できる", () => {
    assert.deepEqual(user.parse({ id: 1, name: "Alice" }), { id: 1, name: "Alice" });
  });

  it("shapeに無いキーは捨てる", () => {
    assert.deepEqual(user.parse({ id: 1, name: "Alice", _csrf: "x" }), { id: 1, name: "Alice" });
  });

  it("項目名がプロトタイプのプロパティ名でも、入力に無ければ無いものとして扱う", () => {
    const schema = $object({ constructor: $string(), toString: $string({ required: true }) }, { required: true });
    assert.deepEqual(schema.parse({ constructor: "x", toString: "y" }), { constructor: "x", toString: "y" });
    const result = schema.safeParse({});
    assert.ok(!result.success);
    assert.deepEqual(
      result.error.issues.map((issue) => issue.path),
      [["toString"]],
    );
  });

  it("不正なフィールド全部のissueをpath付きで集める", () => {
    const result = user.safeParse({ id: "x", name: "" });
    assert.ok(!result.success);
    const paths = new Set(result.error.issues.map((issue) => issue.path.join(".")));
    assert.ok(paths.has("id"));
    assert.ok(paths.has("name"));
  });

  it("extend/pick/omit", () => {
    const withRole = user.extend({ role: $enum(["admin", "user"], { required: true }) });
    assert.deepEqual(withRole.parse({ id: 1, name: "A", role: "admin" }), { id: 1, name: "A", role: "admin" });

    const idOnly = user.pick(["id"]);
    assert.deepEqual(idOnly.parse({ id: 5 }), { id: 5 });

    const withoutEmail = user.omit(["email"]);
    assert.deepEqual(withoutEmail.parse({ id: 1, name: "A" }), { id: 1, name: "A" });
  });

  it("extend/pick/omit/partialはobject自身のrequired/labelを引き継ぎ、refineとdefaultは引き継がない", () => {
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

  it("refineのissueにpathを付けると、その項目のエラーになる", () => {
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

  it("partial()でrequiredが外れると、booleanのdisallowFalseも外れる", () => {
    const patch = $object({ agree: $boolean({ required: { disallowFalse: true } }) }).partial();
    assert.deepEqual(patch.parse({}), {});
    assert.deepEqual(patch.parse({ agree: false }), { agree: false });
  });

  it("partial()はrequiredとdefaultを外し、型固有の制約は残す", () => {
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

  it("deepPartial()は入れ子のobjectにも入る", () => {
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

  it("issueのpathに要素の添字が入る", () => {
    const schema = $array($number({ required: true }), { required: true });
    const result = schema.safeParse([1, "x", 3]);
    assert.ok(!result.success);
    assert.deepEqual(result.error.issues[0]?.path, [1]);
  });

  it("minLength/maxLength", () => {
    const schema = $array($number({ required: true }), { required: true, minLength: 2, maxLength: 3 });
    assert.equal(schema.safeParse([1]).success, false);
    assert.equal(schema.safeParse([1, 2, 3, 4]).success, false);
    assert.equal(schema.safeParse([1, 2]).success, true);
  });
});

describe("union", () => {
  it("候補のどれかが空文字を受け付けるなら、空文字をnullにせず候補に渡す", () => {
    const schema = $union([$number({ required: true }), $string({ required: true, allowEmpty: true })]);
    assert.equal(schema.parse(""), "");
    assert.equal($union([$number({ required: true }), $string({ required: true })]).parse(""), null);
  });

  it("候補のいずれかに合えば受け付ける", () => {
    const schema = $union([$string({ required: true }), $number({ required: true })], { required: true });
    assert.equal(schema.parse("hi"), "hi");
    // stringが先に試され、数値を文字列にして通る。
    assert.equal(schema.parse(42), "42");
  });

  it("先の候補がstrictなら数値を文字列に変換せず失敗するため、次の候補（number）が42のまま通す", () => {
    const schema = $union([$string({ required: true, strict: true }), $number({ required: true })], {
      required: true,
    });
    assert.equal(schema.parse(42), 42);
  });

  it("どの候補にも合わなければ拒否する", () => {
    const schema = $union([$string({ required: true }), $number({ required: true })], { required: true });
    assert.equal(schema.safeParse({}).success, false);
  });
});

describe("object: unknownKey", () => {
  it("指定がなければ、未知の項目を捨てるだけで、issueを出さない", () => {
    assert.deepEqual($object({ id: $number() }).safeParse({ id: 1, extra: "x" }), { success: true, data: { id: 1 } });
  });

  it("warningなら、未知の項目ごとのissueをオブジェクト自身のpathで返し、失敗にはしない", () => {
    const schema = $object({ user: $object({ id: $number() }, { unknownKey: "warning" }) });
    const result = schema.safeParse({ user: { id: 1, a: "x", b: "y" } });
    assert.ok(result.success);
    assert.deepEqual(result.data, { user: { id: 1 } });
    assert.deepEqual(
      result.issues?.map((issue) => [issue.type, issue.code, issue.path.join("."), issue.params.key]),
      [
        ["warning", "unknown_key", "user", "a"],
        ["warning", "unknown_key", "user", "b"],
      ],
    );
  });

  it("errorなら、未知の項目があると失敗する", () => {
    const schema = $object({ id: $number() }, { unknownKey: "error" });
    assert.equal(schema.safeParse({ id: 1 }).success, true);
    const result = schema.safeParse({ id: 1, extra: "x" });
    assert.ok(!result.success);
    assert.deepEqual(
      result.error.issues.map((issue) => [issue.type, issue.code, issue.params.key]),
      [["error", "unknown_key", "extra"]],
    );
  });

  it("外側のオブジェクトの指定は、内側のオブジェクトの指定より優先し、配列の要素にも届く", () => {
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

  it("外側のオブジェクトがfalseなら、内側のオブジェクトがerrorを指定していてもissueを出さない", () => {
    const item = $object({ id: $number() }, { unknownKey: "error" });
    const schema = $object({ item }, { unknownKey: false });
    assert.deepEqual(schema.safeParse({ item: { id: 1, a: "x" } }), { success: true, data: { item: { id: 1 } } });
  });

  it("外側のオブジェクトに指定がなければ、内側のオブジェクトは自分の指定を使う", () => {
    const schema = $object({ item: $object({ id: $number() }, { unknownKey: "error" }) });
    const result = schema.safeParse({ extra: "x", item: { id: 1, a: "x" } });
    assert.ok(!result.success);
    assert.deepEqual(
      result.error.issues.map((issue) => [issue.path.join("."), issue.params.key]),
      [["item", "a"]],
    );
  });

  it("extendで派生したスキーマにも指定を引き継ぐ", () => {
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

  it("スキーマにunknownKeyの指定がなくても、未知の項目があったオブジェクトごとに項目名をまとめて渡す", () => {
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

  it("未知の項目がなければ呼ばない", () => {
    const received: Received[] = [];
    $object({ id: $number() }).parse({ id: 1 }, { onUnknownKeys: receiveTo(received) });
    assert.deepEqual(received, []);
  });

  it("検証に失敗しても、未知の項目名を渡す", () => {
    const received: Received[] = [];
    const schema = $object({ id: $number({ required: true }) });
    assert.equal(schema.safeParse({ extra: "x" }, { onUnknownKeys: receiveTo(received) }).success, false);
    assert.deepEqual(received, [["", ["extra"]]]);
  });

  it("unknownKeyがfalseでも、未知の項目名を渡す", () => {
    const received: Received[] = [];
    $object({ id: $number() }, { unknownKey: false }).parse({ extra: "x" }, { onUnknownKeys: receiveTo(received) });
    assert.deepEqual(received, [["", ["extra"]]]);
  });

  it("unionでは、合った候補が見つけた未知の項目名だけを渡す", () => {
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

  it("unionでどの候補にも合わなければ、未知の項目名を渡さない", () => {
    const schema = $union([$object({ id: $number({ required: true }) }, { required: true })]);
    const received: Received[] = [];
    assert.equal(schema.safeParse({ extra: "x" }, { onUnknownKeys: receiveTo(received) }).success, false);
    assert.deepEqual(received, []);
  });
});
