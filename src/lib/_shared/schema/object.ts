import { fail, hasErrorSeverity, ok, type InternalResult } from "./error.ts";
import { ConfigurableSchema, Schema, type CommonOptions, type Options, type Resolved } from "./schema.ts";
import type { Issue, IssueSeverity, ParseContext } from "./types.ts";
import { typeOf } from "./types.ts";

export interface ObjectOptions<T> extends CommonOptions<T> {
  /**
   * スキーマに無い項目（未知の項目）ごとに出すissueの重大度。どの指定でも、未知の項目は出力に含めない。
   * - 省略: issueを出さない。内側のオブジェクトは、それぞれの指定に従う。
   * - false: issueを出さない。内側のオブジェクトにも出させない。
   *
   * 外側のオブジェクトが指定していれば、この指定は使わない。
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
    // 外側の指定を優先する。入口のスキーマが、内側で再利用しているスキーマの分まで扱いを決められるようにするため。
    const unknownKey = ctx.unknownKey ?? o.unknownKey;
    const fieldCtx = unknownKey == null ? ctx : { ...ctx, unknownKey };

    for (const key of Object.keys(this.shape)) {
      const fieldSchema = this.shape[key]!;
      // プロトタイプ（constructor など）を項目の値として読まない。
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

  extend<S2 extends Shape>(extension: S2): ObjectSchema<Omit<S, keyof S2> & S2, DerivedOptions<O>> {
    return this.derive({ ...this.shape, ...extension } as Omit<S, keyof S2> & S2);
  }

  pick<K extends keyof S>(keys: K[]): ObjectSchema<Pick<S, K>, DerivedOptions<O>> {
    const picked = {} as Pick<S, K>;
    for (const key of keys) picked[key] = this.shape[key];
    return this.derive(picked);
  }

  omit<K extends keyof S>(keys: K[]): ObjectSchema<Omit<S, K>, DerivedOptions<O>> {
    const remaining = { ...this.shape };
    for (const key of keys) delete remaining[key];
    return this.derive(remaining as Omit<S, K>);
  }

  partial(): ObjectSchema<PartialShape<S>, DerivedOptions<O>> {
    const shape = {} as PartialShape<S>;
    for (const key of Object.keys(this.shape) as (keyof S)[]) {
      const field = this.shape[key];
      shape[key] = (field instanceof ConfigurableSchema ? field.optional() : field) as PartialShape<S>[keyof S];
    }
    return this.derive(shape);
  }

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

export function $object<S extends Shape, const O extends ObjectOptions<any> = {}>(
  shape: S,
  options: O & ObjectOptions<InferShape<S>> = {} as O,
): ObjectSchema<S, O> {
  return new ObjectSchema(shape, options);
}
