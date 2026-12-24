import { fail, hasErrorSeverity, ok, type InternalResult } from "./error.ts";
import { ConfigurableSchema, Schema, type CommonOptions, type Options, type Resolved } from "./schema.ts";
import type { Issue, IssueSeverity, ParseContext } from "./types.ts";
import { typeOf } from "./types.ts";

export interface ObjectOptions<T> extends CommonOptions<T> {
  /**
   * スキーマにない項目（未知の項目）ごとに生成するissueの重大度を指定する。どの指定でも未知の項目は出力から除外する。
   * - 省略: issueを生成しない。子のオブジェクトは、自身の指定を使用する。
   * - `false`: issueを生成しない。子のオブジェクトにも生成させない。
   *
   * 指定した値は子のオブジェクトが継承する。親から継承した値がある場合は、この指定を使用しない。
   */
  readonly unknownKey?: IssueSeverity | false;
}

export type Shape = Record<string, Schema<any>>;

export type InferShape<S extends Shape> = {
  [K in keyof S]: S[K]["_output"];
};

type PartialField<F extends Schema<any>> =
  F extends ConfigurableSchema<infer U, any> ? ConfigurableSchema<U, { readonly required: false }> : F;

type PartialShape<S extends Shape> = { [K in keyof S]: PartialField<S[K]> };

type DeepPartialField<F extends Schema<any>> =
  F extends ObjectSchema<infer S2, any> ? ObjectSchema<DeepPartialShape<S2>> : PartialField<F>;

type DeepPartialShape<S extends Shape> = { [K in keyof S]: DeepPartialField<S[K]> };

type DerivedOptions<O> = Omit<O, "refine" | "default"> & ObjectOptions<any>;

export class ObjectSchema<S extends Shape, const O extends ObjectOptions<any> = {}> extends ConfigurableSchema<
  InferShape<S>,
  O
> {
  readonly typeName = "object";
  readonly shape: S;
  declare readonly options: Options<O, ObjectOptions<InferShape<S>>>;

  constructor(shape: S, options: O & ObjectOptions<InferShape<S>>) {
    super(options);
    this.shape = shape;
  }

  protected _parseValue(
    value: unknown,
    ctx: ParseContext,
    o: Resolved<ObjectOptions<InferShape<S>>>,
  ): InternalResult<InferShape<S>> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return fail([
        {
          path: ctx.path,
          type: "error",
          code: "invalid_type",
          key: "object.invalid_type",
          params: { expected: "object", received: typeOf(value) },
        },
      ]);
    }

    const record = value as Record<string, unknown>;
    const output: Record<string, unknown> = {};
    const issues: Issue[] = [];
    const unknownKey = ctx.unknownKey ?? o.unknownKey;
    const fieldCtx = unknownKey == null ? ctx : { ...ctx, unknownKey };

    for (const key of Object.keys(this.shape)) {
      const fieldSchema = this.shape[key]!;
      // プロトタイプ（`constructor`等）を項目の値として取得しない。
      const has = Object.hasOwn(record, key);
      const result = fieldSchema._parse(has ? record[key] : undefined, { ...fieldCtx, path: [...ctx.path, key] });
      if (result.success) {
        if (result.data !== undefined || has) output[key] = result.data;
        if (result.issues?.length) issues.push(...result.issues);
      } else {
        issues.push(...result.issues);
      }
    }

    if (unknownKey || ctx.onUnknownKeys != null) {
      const unknownKeys = Object.keys(record).filter((key) => !Object.hasOwn(this.shape, key));
      if (unknownKey) {
        for (const key of unknownKeys) {
          issues.push({
            // 未知の項目には対応する入力欄がないため、項目ではなくオブジェクト自身のissueにする。
            path: ctx.path,
            type: unknownKey,
            code: "unknown_key",
            key: "object.unknown_key",
            params: { key },
          });
        }
      }
      if (unknownKeys.length > 0) ctx.onUnknownKeys?.(ctx.path, unknownKeys);
    }

    if (hasErrorSeverity(issues)) return fail(issues);
    return ok(output as InferShape<S>, issues);
  }

  private derive<S2 extends Shape>(shape: S2): ObjectSchema<S2, DerivedOptions<O>> {
    const { refine: _refine, default: _default, ...rest } = this.options;
    return new ObjectSchema(shape, rest as DerivedOptions<O>);
  }

  /**
   * 項目を追加したスキーマを返却する。同じ名前の項目は、`extension`のもので置換する。
   * このスキーマの`refine`と`default`は継承しない。
   */
  extend<S2 extends Shape>(extension: S2): ObjectSchema<Omit<S, keyof S2> & S2, DerivedOptions<O>> {
    return this.derive({ ...this.shape, ...extension } as Omit<S, keyof S2> & S2);
  }

  /**
   * `keys`の項目のみで構成されるスキーマを返却する。このスキーマの`refine`と`default`は継承しない。
   */
  pick<K extends keyof S>(keys: K[]): ObjectSchema<Pick<S, K>, DerivedOptions<O>> {
    const picked = {} as Pick<S, K>;
    for (const key of keys) picked[key] = this.shape[key];
    return this.derive(picked);
  }

  /**
   * `keys`の項目を除外したスキーマを返却する。このスキーマの`refine`と`default`は継承しない。
   */
  omit<K extends keyof S>(keys: K[]): ObjectSchema<Omit<S, K>, DerivedOptions<O>> {
    const remaining = { ...this.shape };
    for (const key of keys) delete remaining[key];
    return this.derive(remaining as Omit<S, K>);
  }

  /**
   * 全ての項目で未入力を許容するスキーマを返却する。`$lazy`の項目は変更しない。
   * 各項目の`default`とこのスキーマの`refine`・`default`は継承しない。
   */
  partial(): ObjectSchema<PartialShape<S>, DerivedOptions<O>> {
    const shape = {} as PartialShape<S>;
    for (const key of Object.keys(this.shape) as (keyof S)[]) {
      const field = this.shape[key];
      shape[key] = (field instanceof ConfigurableSchema ? field.optional() : field) as PartialShape<S>[keyof S];
    }
    return this.derive(shape);
  }

  /**
   * 入れ子の`$object`の項目も含めて、全ての項目で未入力を許容するスキーマを返却する。`$array`等の要素は変更しない。
   */
  deepPartial(): ObjectSchema<DeepPartialShape<S>, DerivedOptions<O>> {
    const shape = {} as DeepPartialShape<S>;
    for (const key of Object.keys(this.shape) as (keyof S)[]) {
      const field = this.shape[key];
      const next = field instanceof ObjectSchema ? field.deepPartial() : field;
      shape[key] = (next instanceof ConfigurableSchema ? next.optional() : next) as DeepPartialShape<S>[keyof S];
    }
    return this.derive(shape);
  }
}

/**
 * オブジェクトのスキーマを生成する。
 * `shape`にない項目（未知の項目）は出力から除外する。
 *
 * @param shape 項目名とその項目のスキーマ。
 */
export function $object<S extends Shape, const O extends ObjectOptions<any> = {}>(
  shape: S,
  options: O & ObjectOptions<InferShape<S>> = {} as O,
): ObjectSchema<S, O> {
  return new ObjectSchema(shape, options);
}
