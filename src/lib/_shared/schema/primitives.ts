import { assertTimeZone, getAppTimeZone, fromDate, parseDate, parseDateTime, parseTime } from "../date.ts";
import { isEmail } from "../email.ts";
import { parseNumber } from "../number.ts";
import { graphemeLength, toHalfWidth, toHyphen } from "../string.ts";
import { fail, ok, type InternalResult } from "./error.ts";
import { ConfigurableSchema, type CommonOptions, type Options, type Resolved } from "./schema.ts";
import type { Dynamic, Issue, ParseContext } from "./types.ts";
import { typeOf } from "./types.ts";

export type StringType = "email" | "tel" | "url";

const TEL_PATTERN = /^(?=.*\d)\+?[\d\-() ]+$/; // 国ごとに形式が異なるため、固定パターンは寛容とする。

function isHttpUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === "http:" || protocol === "https:";
}

const STRING_TYPE_CHECKS: Record<StringType, (value: string) => boolean> = {
  email: isEmail,
  tel: (value) => TEL_PATTERN.test(value),
  url: isHttpUrl,
};

export interface StringOptions extends CommonOptions<string> {
  readonly minLength?: Dynamic<number>;
  readonly maxLength?: Dynamic<number>;
  readonly length?: Dynamic<number>;
  readonly trim?: boolean;
  readonly allowEmpty?: boolean;
  readonly type?: StringType;
  readonly pattern?: Dynamic<RegExp>;
}

export class StringSchema<const O extends StringOptions = {}> extends ConfigurableSchema<string, O> {
  readonly typeName = "string";
  declare readonly options: Options<O, StringOptions>;

  constructor(options: O & StringOptions) {
    super(options);
    if (typeof options.pattern === "object" && (options.pattern.global || options.pattern.sticky)) {
      throw new Error("patternにg・yフラグは使用できません。");
    }
  }

  protected _preprocess(value: unknown): unknown {
    if (typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
    if (typeof value === "string" && this.options.type === "tel") {
      return toHyphen(toHalfWidth(value));
    }
    return value;
  }

  acceptsEmptyString(): boolean {
    return this.options.allowEmpty === true;
  }

  protected _parseValue(input: unknown, ctx: ParseContext, o: Resolved<StringOptions>): InternalResult<string> {
    if (typeof input !== "string") {
      return fail([
        {
          path: ctx.path,
          type: "error",
          code: "invalid_type",
          key: "string.invalid_type",
          params: { expected: "string", received: typeOf(input) },
        },
      ]);
    }

    const value = o.trim === false ? input : input.trim();
    const issues: Issue[] = [];
    const needsLength = o.length != null || o.minLength != null || o.maxLength != null;
    const length = needsLength ? graphemeLength(value) : 0;

    if (o.length != null && length !== o.length) {
      issues.push({
        path: ctx.path,
        type: "error",
        code: "length",
        key: "string.length",
        params: { length: o.length },
      });
    }
    if (o.minLength != null && length < o.minLength) {
      issues.push({ path: ctx.path, type: "error", code: "min", key: "string.min", params: { min: o.minLength } });
    }
    if (o.maxLength != null && length > o.maxLength) {
      issues.push({ path: ctx.path, type: "error", code: "max", key: "string.max", params: { max: o.maxLength } });
    }
    if (typeof this.options.pattern === "function" && o.pattern != null && (o.pattern.global || o.pattern.sticky)) {
      throw new Error("patternにg・yフラグは使用できません。");
    }
    if (o.pattern && !o.pattern.test(value)) {
      issues.push({
        path: ctx.path,
        type: "error",
        code: "pattern",
        key: "string.pattern",
        params: { pattern: o.pattern.source },
      });
    }
    if (o.type != null && !STRING_TYPE_CHECKS[o.type](value)) {
      issues.push({ path: ctx.path, type: "error", code: o.type, key: `string.${o.type}`, params: {} });
    }

    if (issues.length > 0) return fail(issues);
    return ok(value);
  }
}

/**
 * 文字列のスキーマを生成する。
 * - 数値と真偽値は文字列に変換して許容する。`strict: true`の場合は拒否する。
 * - 前後の空白を除去する。`trim: false`の場合は保持する。
 * - 空白のみの文字列は未入力として処理する。`allowEmpty: true`の場合は、文字列として許容する。
 * - 長さは見た目の文字数（`graphemeLength()`）でカウントする。
 * - `type: "tel"`は全角とダッシュに見える文字を半角とハイフンに変換してから検証する。`strict: true`の場合は変換しない。
 */
export function $string<const O extends StringOptions = {}>(options: O & StringOptions = {} as O): StringSchema<O> {
  return new StringSchema(options);
}

export interface NumberOptions extends CommonOptions<number> {
  readonly type?: "int" | "float";
  readonly min?: Dynamic<number>;
  readonly max?: Dynamic<number>;
  readonly sign?: "positive" | "negative" | "nonnegative";
  readonly decimals?: number;
}

function decimalPlaces(value: number): number {
  if (Number.isInteger(value)) return 0;
  // `1.2e-7`のような小さい値は`toString()`が指数表記を返却するため、小数で記述した場合（`0.00000012`）の桁数に変換してカウントする。
  const str = Math.abs(value).toString();
  const match = /^(\d+)(?:\.(\d+))?e([+-]\d+)$/i.exec(str);
  if (match) {
    const fractionLength = match[2]?.length ?? 0;
    return Math.max(0, fractionLength - Number(match[3]));
  }
  const dot = str.indexOf(".");
  return dot === -1 ? 0 : str.length - dot - 1;
}

export class NumberSchema<const O extends NumberOptions = {}> extends ConfigurableSchema<number, O> {
  readonly typeName = "number";
  declare readonly options: Options<O, NumberOptions>;

  protected _preprocess(value: unknown): unknown {
    if (typeof value !== "string") return value;
    return parseNumber(value) ?? value;
  }

  protected _parseValue(value: unknown, ctx: ParseContext, o: Resolved<NumberOptions>): InternalResult<number> {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return fail([
        {
          path: ctx.path,
          type: "error",
          code: "invalid_type",
          key: "number.invalid_type",
          params: { expected: "number", received: typeOf(value) },
        },
      ]);
    }

    const issues: Issue[] = [];

    if (o.type === "int" && !Number.isInteger(value)) {
      issues.push({ path: ctx.path, type: "error", code: "int", key: "number.int", params: {} });
    }
    if (o.decimals != null && decimalPlaces(value) > o.decimals) {
      issues.push({
        path: ctx.path,
        type: "error",
        code: "decimals",
        key: "number.decimals",
        params: { decimals: o.decimals },
      });
    }
    if (o.min != null && value < o.min) {
      issues.push({ path: ctx.path, type: "error", code: "min", key: "number.min", params: { min: o.min } });
    }
    if (o.max != null && value > o.max) {
      issues.push({ path: ctx.path, type: "error", code: "max", key: "number.max", params: { max: o.max } });
    }
    switch (o.sign) {
      case "positive":
        if (value <= 0) {
          issues.push({ path: ctx.path, type: "error", code: "positive", key: "number.positive", params: {} });
        }
        break;
      case "negative":
        if (value >= 0) {
          issues.push({ path: ctx.path, type: "error", code: "negative", key: "number.negative", params: {} });
        }
        break;
      case "nonnegative":
        if (value < 0) {
          issues.push({ path: ctx.path, type: "error", code: "nonnegative", key: "number.nonnegative", params: {} });
        }
        break;
      case undefined:
        break;
    }

    if (issues.length > 0) return fail(issues);
    return ok(value);
  }
}

/**
 * 数値のスキーマを生成する。
 * 文字列は`parseNumber()`で数値に変換して許容する。`strict: true`の場合は拒否する。`NaN`と無限大は拒否する。
 */
export function $number<const O extends NumberOptions = {}>(options: O & NumberOptions = {} as O): NumberSchema<O> {
  return new NumberSchema(options);
}

export type BooleanRequiredOption = boolean | { readonly nullable?: boolean; readonly disallowFalse?: boolean };

export interface BooleanOptions extends CommonOptions<boolean> {
  readonly required?: Dynamic<BooleanRequiredOption>;
}

/**
 * 真偽値の`required`の指定が`false`も拒否するもの（`{ disallowFalse: true }`）の場合は`true`。
 */
export function disallowsFalse(required: BooleanRequiredOption | undefined): boolean {
  return typeof required === "object" && required.disallowFalse === true;
}

export class BooleanSchema<const O extends BooleanOptions = {}> extends ConfigurableSchema<boolean, O> {
  readonly typeName = "boolean";
  declare readonly options: Options<O, BooleanOptions>;

  protected _preprocess(value: unknown): unknown {
    if (typeof value !== "string") return value;
    switch (value.toLowerCase()) {
      case "true":
      case "on":
        return true;
      case "false":
      case "off":
        return false;
      default:
        return value;
    }
  }

  protected _parseValue(value: unknown, ctx: ParseContext, o: Resolved<BooleanOptions>): InternalResult<boolean> {
    if (typeof value !== "boolean") {
      return fail([
        {
          path: ctx.path,
          type: "error",
          code: "invalid_type",
          key: "boolean.invalid_type",
          params: { expected: "boolean", received: typeOf(value) },
        },
      ]);
    }
    if (!value && disallowsFalse(o.required)) {
      return fail([{ path: ctx.path, type: "error", code: "required", key: "boolean.required", params: {} }]);
    }
    return ok(value);
  }
}

/**
 * 真偽値のスキーマを生成する。
 * 次の文字列は変換して許容する。大文字と小文字は区別しない。`strict: true`の場合は拒否する。
 *
 * | 文字列 | 変換後 |
 * | --- | --- |
 * | `"true"`・`"on"` | `true` |
 * | `"false"`・`"off"` | `false` |
 *
 * @param options.required 必須の指定。
 *   `{ disallowFalse: true }`を指定した場合は`false`も拒否する。
 */
export function $boolean<const O extends BooleanOptions = {}>(options: O & BooleanOptions = {} as O): BooleanSchema<O> {
  return new BooleanSchema(options);
}

export interface DateOptions extends CommonOptions<Temporal.PlainDate> {
  readonly min?: Dynamic<Temporal.PlainDate>;
  readonly max?: Dynamic<Temporal.PlainDate>;
}

export class DateSchema<const O extends DateOptions = {}> extends ConfigurableSchema<Temporal.PlainDate, O> {
  readonly typeName = "date";
  declare readonly options: Options<O, DateOptions>;

  protected _preprocess(value: unknown): unknown {
    if (typeof value !== "string") return value;
    return parseDate(value.trim()) ?? value;
  }

  protected _parseValue(
    value: unknown,
    ctx: ParseContext,
    o: Resolved<DateOptions>,
  ): InternalResult<Temporal.PlainDate> {
    if (!(value instanceof Temporal.PlainDate)) {
      return fail([
        {
          path: ctx.path,
          type: "error",
          code: "invalid_type",
          key: "date.invalid_type",
          params: { expected: "date", received: typeOf(value) },
        },
      ]);
    }

    const issues: Issue[] = [];

    if (o.min != null && Temporal.PlainDate.compare(value, o.min) < 0) {
      issues.push({ path: ctx.path, type: "error", code: "min", key: "date.min", params: { min: o.min.toString() } });
    }
    if (o.max != null && Temporal.PlainDate.compare(value, o.max) > 0) {
      issues.push({ path: ctx.path, type: "error", code: "max", key: "date.max", params: { max: o.max.toString() } });
    }

    if (issues.length > 0) return fail(issues);
    return ok(value);
  }
}

/**
 * 日付（`Temporal.PlainDate`）のスキーマを生成する。
 * `YYYY-MM-DD`の文字列は、日付に変換して許容する。`strict: true`の場合は拒否する。
 */
export function $date<const O extends DateOptions = {}>(options: O & DateOptions = {} as O): DateSchema<O> {
  return new DateSchema(options);
}

export interface DateTimeOptions extends CommonOptions<Temporal.ZonedDateTime> {
  readonly min?: Dynamic<Temporal.ZonedDateTime>;
  readonly max?: Dynamic<Temporal.ZonedDateTime>;
  readonly timeZone?: string;
}

export class DateTimeSchema<const O extends DateTimeOptions = {}> extends ConfigurableSchema<
  Temporal.ZonedDateTime,
  O
> {
  readonly typeName = "datetime";
  declare readonly options: Options<O, DateTimeOptions>;

  constructor(options: O & DateTimeOptions) {
    super(options);
    if (options.timeZone != null) assertTimeZone(options.timeZone);
  }

  get timeZone(): string {
    return this.options.timeZone ?? getAppTimeZone();
  }

  protected _preprocess(value: unknown): unknown {
    const timeZone = this.timeZone;
    if (typeof value === "string") return parseDateTime(value.trim(), timeZone) ?? value;
    if (value instanceof Date && !Number.isNaN(value.getTime())) return fromDate(value, timeZone);
    if (value instanceof Temporal.Instant) return value.toZonedDateTimeISO(timeZone);
    return value;
  }

  protected _parseValue(
    value: unknown,
    ctx: ParseContext,
    o: Resolved<DateTimeOptions>,
  ): InternalResult<Temporal.ZonedDateTime> {
    if (!(value instanceof Temporal.ZonedDateTime)) {
      return fail([
        {
          path: ctx.path,
          type: "error",
          code: "invalid_type",
          key: "datetime.invalid_type",
          params: { expected: "datetime", received: typeOf(value) },
        },
      ]);
    }

    const issues: Issue[] = [];

    if (o.min != null && Temporal.ZonedDateTime.compare(value, o.min) < 0) {
      issues.push({
        path: ctx.path,
        type: "error",
        code: "min",
        key: "datetime.min",
        params: { min: o.min.withTimeZone(this.timeZone).toPlainDateTime().toString() },
      });
    }
    if (o.max != null && Temporal.ZonedDateTime.compare(value, o.max) > 0) {
      issues.push({
        path: ctx.path,
        type: "error",
        code: "max",
        key: "datetime.max",
        params: { max: o.max.withTimeZone(this.timeZone).toPlainDateTime().toString() },
      });
    }

    if (issues.length > 0) return fail(issues);
    return ok(value);
  }
}

/**
 * 日時（`Temporal.ZonedDateTime`）のスキーマを生成する。
 * 文字列（`parseDateTime()`が解釈可能な形）・`Date`・`Temporal.Instant`は、`timeZone`の日時に変換して許容する。`strict: true`の場合は拒否する。
 *
 * @param options.timeZone タイムゾーンのID（`Asia/Tokyo`等）。
 *   文字列・`Date`・`Temporal.Instant`を日時に変換するときに使用する。
 *   オフセットのない文字列は、このタイムゾーンでの日時として解釈する。
 *   省略した場合はアプリのタイムゾーン。
 *   不正なIDの場合は例外をスローする。
 */
export function $datetime<const O extends DateTimeOptions = {}>(
  options: O & DateTimeOptions = {} as O,
): DateTimeSchema<O> {
  return new DateTimeSchema(options);
}

export interface TimeOptions extends CommonOptions<Temporal.PlainTime> {
  readonly min?: Dynamic<Temporal.PlainTime>;
  readonly max?: Dynamic<Temporal.PlainTime>;
}

export class TimeSchema<const O extends TimeOptions = {}> extends ConfigurableSchema<Temporal.PlainTime, O> {
  readonly typeName = "time";
  declare readonly options: Options<O, TimeOptions>;

  protected _preprocess(value: unknown): unknown {
    if (typeof value !== "string") return value;
    return parseTime(value.trim()) ?? value;
  }

  protected _parseValue(
    value: unknown,
    ctx: ParseContext,
    o: Resolved<TimeOptions>,
  ): InternalResult<Temporal.PlainTime> {
    if (!(value instanceof Temporal.PlainTime)) {
      return fail([
        {
          path: ctx.path,
          type: "error",
          code: "invalid_type",
          key: "time.invalid_type",
          params: { expected: "time", received: typeOf(value) },
        },
      ]);
    }

    const issues: Issue[] = [];

    if (o.min != null && Temporal.PlainTime.compare(value, o.min) < 0) {
      issues.push({
        path: ctx.path,
        type: "error",
        code: "min",
        key: "time.min",
        params: { min: o.min.toString() },
      });
    }
    if (o.max != null && Temporal.PlainTime.compare(value, o.max) > 0) {
      issues.push({
        path: ctx.path,
        type: "error",
        code: "max",
        key: "time.max",
        params: { max: o.max.toString() },
      });
    }

    if (issues.length > 0) return fail(issues);
    return ok(value);
  }
}

/**
 * 時刻（`Temporal.PlainTime`）のスキーマを生成する。
 * `HH:mm`の文字列は時刻に変換して許容する。`strict: true`の場合は拒否する。
 */
export function $time<const O extends TimeOptions = {}>(options: O & TimeOptions = {} as O): TimeSchema<O> {
  return new TimeSchema(options);
}

type Literal = string | number | boolean;

export class LiteralSchema<T extends Literal, const O extends CommonOptions<T> = {}> extends ConfigurableSchema<T, O> {
  readonly typeName = "literal";
  private readonly literalValue: T;

  constructor(literalValue: T, options: O & CommonOptions<T>) {
    super(options);
    this.literalValue = literalValue;
  }

  protected _parseValue(value: unknown, ctx: ParseContext): InternalResult<T> {
    if (value !== this.literalValue) {
      return fail([
        {
          path: ctx.path,
          type: "error",
          code: "invalid_literal",
          key: "literal.invalid_literal",
          params: { expected: this.literalValue, received: value },
        },
      ]);
    }
    return ok(value as T);
  }
}

/**
 * `value`と厳密に等しい（`===`）値のみを許容するスキーマを生成する。文字列から数値や真偽値への変換はしない。
 */
export function $literal<T extends Literal, const O extends CommonOptions<T> = {}>(
  value: T,
  options: O & CommonOptions<T> = {} as O,
): LiteralSchema<T, O> {
  return new LiteralSchema(value, options);
}

export class AnySchema<const O extends CommonOptions<any> = {}> extends ConfigurableSchema<any, O> {
  readonly typeName = "any";

  protected _parseValue(value: unknown): InternalResult<any> {
    return ok(value);
  }
}

/**
 * どの値もそのまま許容するスキーマを生成する。出力の型は`any`。
 * ただし、空白のみの文字列は未入力（`null`）として処理する。
 */
export function $any<const O extends CommonOptions<any> = {}>(options: O & CommonOptions<any> = {} as O): AnySchema<O> {
  return new AnySchema(options);
}

export class UnknownSchema<const O extends CommonOptions<unknown> = {}> extends ConfigurableSchema<unknown, O> {
  readonly typeName = "unknown";

  protected _parseValue(value: unknown): InternalResult<unknown> {
    return ok(value);
  }
}

/**
 * どの値もそのまま許容するスキーマを生成する。出力の型は`unknown`。
 * ただし、空白のみの文字列は未入力（`null`）として処理する。
 */
export function $unknown<const O extends CommonOptions<unknown> = {}>(
  options: O & CommonOptions<unknown> = {} as O,
): UnknownSchema<O> {
  return new UnknownSchema(options);
}
