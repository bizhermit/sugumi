import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { $boolean, $number, $string } from "../../../../../src/lib/_shared/schema/primitives.ts";
import { $record } from "../../../../../src/lib/_shared/schema/record.ts";
import type { Infer } from "../../../../../src/lib/_shared/schema/schema.ts";
import { $tuple } from "../../../../../src/lib/_shared/schema/tuple.ts";

describe("record", () => {
  const scores = $record($number({ required: true }), { required: true });

  it("全ての値が要素のスキーマに適合するオブジェクトを許容する", () => {
    assert.deepEqual(scores.parse({ tokyo: 100, osaka: 50 }), { tokyo: 100, osaka: 50 });
  });

  it("オブジェクト以外は拒否する", () => {
    assert.equal(scores.safeParse([1, 2]).success, false);
    assert.equal(scores.safeParse("x").success, false);
  });

  it("issueの`path`にキーが設定される", () => {
    const result = scores.safeParse({ tokyo: 100, osaka: "x" });
    assert.ok(!result.success);
    assert.deepEqual(result.error.issues[0]?.path, ["osaka"]);
  });

  it("キーの数の`minLength`・`maxLength`・`length`", () => {
    const bounded = $record($number({ required: true }), { required: true, minLength: 1, maxLength: 2 });
    assert.equal(bounded.safeParse({}).success, false);
    assert.equal(bounded.safeParse({ a: 1, b: 2, c: 3 }).success, false);
    assert.equal(bounded.safeParse({ a: 1 }).success, true);

    const exact = $record($number({ required: true }), { required: true, length: 2 });
    assert.equal(exact.safeParse({ a: 1 }).success, false);
    assert.equal(exact.safeParse({ a: 1, b: 2 }).success, true);
  });

  it("出力の型は`Record<string, T>`", () => {
    type Scores = Infer<typeof scores>;
    const value: Scores = { tokyo: 1 };
    assert.equal(value.tokyo, 1);
  });
});

describe("tuple", () => {
  const point = $tuple([$number({ required: true }), $number({ required: true })], { required: true });

  it("固定長で位置ごとに検証する", () => {
    assert.deepEqual(point.parse([1, 2]), [1, 2]);
  });

  it("配列以外は拒否する", () => {
    assert.equal(point.safeParse({ 0: 1, 1: 2 }).success, false);
  });

  it("長さが異なる場合は拒否する", () => {
    assert.equal(point.safeParse([1]).success, false);
    assert.equal(point.safeParse([1, 2, 3]).success, false);
  });

  it("issueの`path`に位置が設定される", () => {
    const result = point.safeParse([1, "x"]);
    assert.ok(!result.success);
    assert.deepEqual(result.error.issues[0]?.path, [1]);
  });

  it("出力の型は位置ごとの型", () => {
    const mixed = $tuple([$string({ required: true }), $number({ required: true }), $boolean({ required: true })], {
      required: true,
    });
    type Mixed = Infer<typeof mixed>;
    const value: Mixed = ["a", 1, true];
    assert.deepEqual(value, ["a", 1, true]);
  });
});
