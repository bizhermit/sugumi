import { fail, type InternalResult } from "./error.ts";
import { ConfigurableSchema, Schema, type CommonOptions, type Options } from "./schema.ts";
import type { Issue, ParseContext, UnknownKeysHandler } from "./types.ts";

type Members = readonly [Schema<any>, ...Schema<any>[]];
type UnionOutput<T extends Members> = T[number]["_output"];

export class UnionSchema<T extends Members, const O extends CommonOptions<any> = {}> extends ConfigurableSchema<
  UnionOutput<T>,
  O
> {
  readonly typeName = "union";
  readonly members: T;
  declare readonly options: Options<O, CommonOptions<UnionOutput<T>>>;

  constructor(members: T, options: O & CommonOptions<UnionOutput<T>>) {
    super(options);
    this.members = members;
  }

  acceptsEmptyString(): boolean {
    return this.members.some((member) => member instanceof ConfigurableSchema && member.acceptsEmptyString());
  }

  protected _parseValue(value: unknown, ctx: ParseContext): InternalResult<UnionOutput<T>> {
    const issues: Issue[] = [];
    const { onUnknownKeys } = ctx;

    for (const member of this.members) {
      // 合わなかった候補が見つけた未知の項目は、呼び出し側に渡さない。合った候補には定義されている項目かもしれないため。
      const pending: Parameters<UnknownKeysHandler>[] = [];
      const memberCtx: ParseContext =
        onUnknownKeys == null ? ctx : { ...ctx, onUnknownKeys: (...args) => void pending.push(args) };
      const result = member._parse(value, memberCtx);
      if (result.success) {
        for (const args of pending) onUnknownKeys?.(...args);
        return result as InternalResult<UnionOutput<T>>;
      }
      issues.push(...result.issues);
    }

    return fail([
      { path: ctx.path, type: "error", code: "invalid_union", key: "union.invalid_union", params: {} },
      ...issues,
    ]);
  }
}

export function $union<T extends Members, const O extends CommonOptions<any> = {}>(
  members: T,
  options: O & CommonOptions<UnionOutput<T>> = {} as O,
): UnionSchema<T, O> {
  return new UnionSchema(members, options);
}
