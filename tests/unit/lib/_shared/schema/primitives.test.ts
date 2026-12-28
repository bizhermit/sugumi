import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { $enum } from "../../../../../src/lib/_shared/schema/enum.ts";
import {
  $boolean,
  $date,
  $datetime,
  $literal,
  $number,
  $string,
  $time,
  type StringType,
} from "../../../../../src/lib/_shared/schema/primitives.ts";

describe("string", () => {
  it("指定しない場合は、任意で`undefined`も`null`も許容する", () => {
    assert.equal($string().parse(undefined), undefined);
    assert.equal($string().parse(null), null);
  });

  it("文字列を許容する", () => {
    assert.equal($string({ required: true }).parse("hello"), "hello");
  });

  it("文字列に変換不可の値は拒否する", () => {
    assert.throws(() => $string({ required: true }).parse({}), /string\.invalid_type/);
  });

  it("`required`で`undefined`も`null`も拒否する", () => {
    assert.throws(() => $string({ required: true }).parse(undefined), /\.required/);
    assert.throws(() => $string({ required: true }).parse(null), /\.required/);
  });

  it("`minLength`・`maxLength`", () => {
    const schema = $string({ minLength: 3, maxLength: 5 });
    assert.equal(schema.safeParse("ab").success, false);
    assert.equal(schema.safeParse("abcdef").success, false);
    assert.equal(schema.safeParse("abc").success, true);
  });

  it("`type`（`email`・`tel`・`url`）に応じた形式を検証し、issueの`code`に`type`の値を設定する", () => {
    const cases: [StringType, string[], string[]][] = [
      ["email", ["a@b.com", "first.last+tag@example.co.jp"], ["not-an-email", "a@b", "a @b.com"]],
      ["tel", ["03-1234-5678", "+81 3 1234 5678", "(03) 1234-5678", "09012345678"], ["abc", "-", "03-1234-5678x"]],
      [
        "url",
        ["https://example.com", "http://example.com/path?q=1"],
        ["example.com", "javascript:alert(1)", "ftp://x"],
      ],
    ];
    for (const [type, valid, invalid] of cases) {
      const schema = $string({ type });
      for (const value of valid) assert.equal(schema.safeParse(value).success, true, `${type} ${value}`);
      for (const value of invalid) {
        const result = schema.safeParse(value);
        assert.ok(!result.success, `${type} ${value}`);
        assert.equal(result.error.issues[0]?.code, type);
      }
    }
  });

  it("`lastIndex`によって検証の成否が異なるため、`pattern`に`g`・`y`フラグは使用不可", () => {
    assert.throws(() => $string({ pattern: /^a+$/g }), /g・yフラグ/);
    assert.throws(() => $string({ pattern: /^a+$/y }), /g・yフラグ/);
  });

  it("`tel`は全角を半角に変換して検証し、変換後の値を返却する", () => {
    assert.equal($string({ type: "tel" }).parse("０３−１２３４−５６７８"), "03-1234-5678");
  });

  it("`type`と`pattern`は両方適用される", () => {
    const corporate = $string({ type: "email", pattern: /@example\.com$/ });
    assert.equal(corporate.safeParse("a@example.com").success, true);
    assert.equal(corporate.safeParse("a@other.com").success, false);
  });

  it("サロゲートペアは1文字とカウントする", () => {
    assert.equal($string({ length: 2 }).safeParse("😀😀").success, true);
    assert.equal($string({ length: 4 }).safeParse("😀😀").success, false);
  });

  it("結合文字は1文字とカウントする", () => {
    const combining = "é";
    assert.equal($string({ length: 1 }).safeParse(combining).success, true);
    assert.equal($string({ minLength: 2 }).safeParse(combining).success, false);
  });

  it("前後の空白は除去し、`trim: false`の場合は保持する", () => {
    assert.equal($string().parse("  a  "), "a");
    assert.equal($string({ trim: false }).parse("  a  "), "  a  ");
  });

  it("空文字は値がない（`null`）として処理し、`required`の場合は`required`のissueを返却する", () => {
    assert.equal($string().parse(""), null);
    assert.equal($string().parse("   "), null);
    assert.equal($string({ trim: false }).parse("   "), null);
    const result = $string({ required: true }).safeParse("");
    assert.ok(!result.success);
    assert.equal(result.error.issues[0]?.code, "required");
  });

  it("`strict`の場合も空文字は`null`にし、前後の空白も除去する", () => {
    assert.equal($string({ strict: true }).parse(""), null);
    assert.throws(() => $string({ required: true, strict: true }).parse(""), /\.required/);
    assert.equal($string({ strict: true }).parse("  a  "), "a");
  });

  it("`allowEmpty`の場合は、空文字を値として許容する", () => {
    assert.equal($string({ required: true, allowEmpty: true }).parse(""), "");
    assert.equal($string({ required: true, allowEmpty: true }).parse("  "), "");
    assert.equal($string({ required: true, allowEmpty: true, trim: false }).parse("  "), "  ");
  });

  it("number・booleanは文字列にし、`strict`の場合は拒否する", () => {
    assert.equal($string().parse(42), "42");
    assert.equal($string().parse(true), "true");
    assert.equal($string({ minLength: 3 }).safeParse(42).success, false);
    assert.equal($string({ strict: true }).safeParse(42).success, false);
  });
});

describe("number", () => {
  it("数値を許容する", () => {
    assert.equal($number().parse(3.14), 3.14);
  });

  it("`NaN`・`Infinity`・数値に変換不可の文字列は拒否する", () => {
    assert.throws(() => $number({ required: true }).parse(Number.NaN), /number\.invalid_type/);
    assert.throws(() => $number({ required: true }).parse(Number.POSITIVE_INFINITY), /number\.invalid_type/);
    assert.throws(() => $number({ required: true }).parse("not-a-number"), /number\.invalid_type/);
  });

  it('`type: "int"`・`min`・`max`・`sign`', () => {
    assert.equal($number({ type: "int" }).safeParse(1.5).success, false);
    assert.equal($number({ min: 0, max: 10 }).safeParse(11).success, false);
    assert.equal($number({ sign: "positive" }).safeParse(-1).success, false);
    assert.equal($number({ sign: "negative" }).safeParse(1).success, false);
    assert.equal($number({ sign: "nonnegative" }).safeParse(0).success, true);
  });

  it("decimals", () => {
    assert.equal($number({ decimals: 2 }).safeParse(1.23).success, true);
    assert.equal($number({ decimals: 2 }).safeParse(1.234).success, false);
    assert.equal($number({ decimals: 0 }).safeParse(5).success, true);
    assert.equal($number({ decimals: 2 }).safeParse(1.2e-7).success, false);
  });

  it("全角の数字と記号を半角に変換し、桁区切りのカンマを除去する", () => {
    assert.equal($number().parse("１，２３４．５"), 1234.5);
    assert.equal($number().parse("−１"), -1);
    assert.equal($number().parse("ー1"), -1);
  });

  it("10進の数字の文字列のみを数値にする", () => {
    assert.equal($number().parse("1"), 1);
    assert.equal($number().parse(" -1.5 "), -1.5);
    assert.equal($number({ type: "int" }).safeParse("1.5").success, false);
    for (const text of ["0x10", "1e3", "Infinity", "1 000"]) {
      assert.equal($number().safeParse(text).success, false, text);
    }
  });

  it("空文字は値がない（`null`）として処理し、`default`は`undefined`にのみ適用される", () => {
    assert.equal($number().parse(""), null);
    assert.equal($number().parse("  "), null);
    assert.equal($number({ default: 10 }).parse(""), null);
    assert.throws(() => $number({ required: true }).parse(""), /\.required/);
  });

  it("`strict`の場合は文字列を拒否する", () => {
    assert.equal($number({ strict: true }).safeParse("1").success, false);
  });
});

describe("boolean", () => {
  it("真偽値を許容する", () => {
    assert.equal($boolean({ required: true }).parse(true), true);
    assert.throws(() => $boolean({ required: true }).parse("yes"));
  });

  it("大文字小文字を問わず、`true`・`false`・`on`・`off`の文字列を真偽値に変換する", () => {
    assert.equal($boolean().parse("true"), true);
    assert.equal($boolean().parse("FALSE"), false);
    assert.equal($boolean().parse("On"), true);
    assert.equal($boolean().parse("off"), false);
    assert.throws(() => $boolean({ required: true }).parse("1"));
  });

  it("空文字は値がない（`null`）として処理する", () => {
    assert.equal($boolean().parse(""), null);
    assert.throws(() => $boolean({ required: true }).parse(""), /\.required/);
  });

  it("`default: false`は、`undefined`を`false`に変換する（未チェックのチェックボックス）", () => {
    assert.equal($boolean({ required: true, default: false }).parse(undefined), false);
  });

  it("`required: { disallowFalse: true }`は`false`も拒否する（同意のチェックボックス）", () => {
    const agreed = $boolean({ required: { disallowFalse: true } });
    assert.equal(agreed.parse("on"), true);
    for (const input of [false, "off", undefined, ""]) {
      const result = agreed.safeParse(input);
      assert.ok(!result.success, String(input));
      assert.equal(result.error.issues[0]?.code, "required");
    }
  });

  it("`strict`の場合は文字列を拒否する", () => {
    assert.equal($boolean({ strict: true }).safeParse("true").success, false);
  });
});

describe("date", () => {
  it("`YYYY-MM-DD`の文字列を`PlainDate`にする", () => {
    assert.equal($date().parse("2024-01-15")?.toString(), "2024-01-15");
    const d = Temporal.PlainDate.from("2024-01-15");
    assert.equal($date({ required: true }).parse(d), d);
  });

  it("存在しない日付と日付のみでない形式は拒否する", () => {
    for (const text of ["2024-02-30", "2024-13-01", "2024-01-15T09:30", "2024/01/15", "Jan 15 2024", "20240115"]) {
      assert.equal($date().safeParse(text).success, false, text);
    }
    assert.equal($date().safeParse("2000-02-29").success, true);
    assert.equal($date().safeParse("1900-02-29").success, false);
  });

  it("空文字は値がない（`null`）として処理する", () => {
    assert.equal($date().parse(""), null);
    assert.throws(() => $date({ required: true }).parse(""), /\.required/);
  });

  it("`min`・`max`は暦の日付で比較する", () => {
    const schema = $date({ min: Temporal.PlainDate.from("2024-01-01"), max: Temporal.PlainDate.from("2024-12-31") });
    assert.equal(schema.safeParse("2023-12-31").success, false);
    assert.equal(schema.safeParse("2024-01-01").success, true);
    assert.equal(schema.safeParse("2024-12-31").success, true);
    assert.equal(schema.safeParse("2025-01-01").success, false);
  });

  it("`strict`の場合は文字列を拒否する", () => {
    assert.equal($date({ strict: true }).safeParse("2024-01-15").success, false);
  });
});

describe("datetime", () => {
  it("タイムゾーンなしの文字列は、アプリのタイムゾーン（既定は`Asia/Tokyo`）の日時にする", () => {
    const parsed = $datetime().parse("2024-01-15T09:30");
    assert.equal(parsed?.toString(), "2024-01-15T09:30:00+09:00[Asia/Tokyo]");
    assert.equal(
      $datetime({ timeZone: "UTC" }).parse("2024-01-15T09:30")?.toString(),
      "2024-01-15T09:30:00+00:00[UTC]",
    );
  });

  it("`Z`やオフセット付きの文字列はその時刻として処理し、アプリのタイムゾーンに変換する", () => {
    assert.equal($datetime().parse("2024-01-15T00:00:00Z")?.toString(), "2024-01-15T09:00:00+09:00[Asia/Tokyo]");
    assert.equal($datetime().parse("2024-01-15T09:00:00+09:00")?.epochMilliseconds, Date.parse("2024-01-15T00:00:00Z"));
  });

  it("DBの`timestamptz`（`Date`）と`Instant`も許容する", () => {
    const date = new Date("2024-01-15T00:00:00Z");
    assert.equal($datetime().parse(date)?.toString(), "2024-01-15T09:00:00+09:00[Asia/Tokyo]");
    assert.equal($datetime().parse(Temporal.Instant.from("2024-01-15T00:00:00Z"))?.hour, 9);
  });

  it("存在しない日時と日付のみの形式は拒否する", () => {
    for (const text of ["2024-02-30T00:00", "2024-01-15T24:00", "2024-01-15", "2024/01/15 09:30"]) {
      assert.equal($datetime().safeParse(text).success, false, text);
    }
  });

  it("`min`・`max`", () => {
    const schema = $datetime({ min: Temporal.ZonedDateTime.from("2024-01-15T09:00[Asia/Tokyo]") });
    assert.equal(schema.safeParse("2024-01-15T08:59").success, false);
    assert.equal(schema.safeParse("2024-01-15T09:00").success, true);
    const result = schema.safeParse("2024-01-15T08:59");
    assert.ok(!result.success);
    assert.deepEqual(result.error.issues[0]?.params, { min: "2024-01-15T09:00:00" });
  });

  it("`min`・`max`で別のタイムゾーンが指定されていた場合も、メッセージはスキーマのタイムゾーンを出力する", () => {
    const schema = $datetime({ min: Temporal.ZonedDateTime.from("2024-01-15T00:00[UTC]") });
    assert.equal(schema.safeParse("2024-01-15T08:59").success, false);
    assert.equal(schema.safeParse("2024-01-15T09:00").success, true);
    const result = schema.safeParse("2024-01-15T08:59");
    assert.ok(!result.success);
    assert.deepEqual(result.error.issues[0]?.params, { min: "2024-01-15T09:00:00" });
  });

  it("`timeZone`に存在しないIDを指定した場合は、スキーマを生成する時点で`RangeError`をスローする", () => {
    assert.throws(() => $datetime({ timeZone: "Tokyo" }), RangeError);
  });

  it("60秒の指定はエラー", () => {
    assert.equal($datetime().safeParse("2024-01-15T09:30:60").success, false);
  });
});

describe("time", () => {
  it("`HH:mm[:ss]`の文字列を`PlainTime`にする", () => {
    assert.equal($time().parse("09:30")?.toString(), "09:30:00");
    assert.equal($time().parse("09:30:15")?.second, 15);
  });

  it("存在しない時刻と想定外の形式は拒否する", () => {
    for (const text of ["24:00", "09:60", "9:30", "0930", "2024-01-15T09:30"]) {
      assert.equal($time().safeParse(text).success, false, text);
    }
  });

  it("`min`・`max`", () => {
    const schema = $time({ min: Temporal.PlainTime.from("09:00"), max: Temporal.PlainTime.from("18:00") });
    assert.equal(schema.safeParse("08:59").success, false);
    assert.equal(schema.safeParse("18:00").success, true);
    assert.equal(schema.safeParse("18:01").success, false);
  });

  it("`min`・`max`の文言は秒を省略しない", () => {
    const result = $time({ min: Temporal.PlainTime.from("09:30:30") }).safeParse("09:30:10");
    assert.ok(!result.success);
    assert.deepEqual(result.error.issues[0]?.params, { min: "09:30:30" });
  });
});

describe("`literal`・`enum`", () => {
  it("literal", () => {
    assert.equal($literal("admin", { required: true }).parse("admin"), "admin");
    assert.throws(() => $literal("admin", { required: true }).parse("user"));
  });

  it("enum", () => {
    const role = $enum(["admin", "user", "guest"], { required: true });
    assert.equal(role.parse("user"), "user");
    assert.throws(() => role.parse("root"));
  });

  it('空文字は値がない（`null`）として処理し、選択肢に`""`がある場合は値として許容する', () => {
    assert.equal($literal("admin").parse(""), null);
    assert.equal($enum(["admin", "user"]).parse(""), null);
    assert.throws(() => $enum(["admin", "user"], { required: true }).parse(""), /\.required/);
    assert.equal($enum(["", "admin"], { required: true }).parse(""), "");
  });
});

describe("共通オプション", () => {
  it("`required: { nullable: true }`は`null`のみを許容し、空文字も`null`に変換されるため許容する", () => {
    const schema = $string({ required: { nullable: true } });
    assert.equal(schema.parse(null), null);
    assert.equal(schema.parse(""), null);
    assert.throws(() => schema.parse(undefined), /\.required/);
  });

  it("`default`は`undefined`の場合のみ適用する", () => {
    const schema = $number({ default: 10 });
    assert.equal(schema.parse(undefined), 10);
    assert.equal(schema.parse(5), 5);
  });

  it("`refine`で独自の検証を追加可能", () => {
    const even = $number({ required: true, refine: (n) => n % 2 !== 0 && { code: "even" } });
    assert.equal(even.safeParse(3).success, false);
    assert.equal(even.parse(4), 4);
  });

  it("`refine`は複数のissueを返却可能", () => {
    const schema = $number({
      required: true,
      refine: (n) => {
        const issues = [];
        if (n % 2 !== 0) issues.push({ code: "even" });
        if (n <= 0) issues.push({ code: "positive" });
        return issues;
      },
    });
    const result = schema.safeParse(-3);
    assert.ok(!result.success);
    assert.deepEqual(
      result.error.issues.map((i) => i.code),
      ["even", "positive"],
    );
    assert.ok(result.error.issues.every((i) => i.type === "error"));
  });

  it("`refine`のissueの`type`を`warning`・`info`にした場合は、失敗させずに成功結果に付与可能", () => {
    const schema = $number({
      required: true,
      refine: (n) => (n > 100 ? { code: "large", type: "warning" as const } : undefined),
    });
    const result = schema.safeParse(200);
    assert.ok(result.success);
    assert.equal(result.data, 200);
    assert.equal(result.issues?.[0]?.code, "large");
    assert.equal(result.issues?.[0]?.type, "warning");
  });
});
