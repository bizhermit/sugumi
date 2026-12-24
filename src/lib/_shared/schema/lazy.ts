import type { InternalResult } from "./error.ts";
import { Schema } from "./schema.ts";
import type { ParseContext } from "./types.ts";

export class LazySchema<T> extends Schema<T> {
  private readonly getter: () => Schema<T>;
  private resolved: Schema<T> | undefined;

  constructor(getter: () => Schema<T>) {
    super();
    this.getter = getter;
  }

  get schema(): Schema<T> {
    this.resolved ??= this.getter();
    return this.resolved;
  }

  _parse(input: unknown, ctx: ParseContext): InternalResult<T> {
    return this.schema._parse(input, ctx);
  }
}

/**
 * `getter`が返却するスキーマに検証を委譲するスキーマを生成する。
 * `getter`は`$lazy()`を呼び出したときではなく、最初に検証か`walk()`で使用するときに1回のみ呼び出す。そのため、自分自身を含む再帰的なスキーマを定義可能。
 */
export function $lazy<T>(getter: () => Schema<T>): LazySchema<T> {
  return new LazySchema(getter);
}
