export type PathSegment = string | number;

export type IssueSeverity = "error" | "warning" | "info";

export type Issue = {
  readonly path: PathSegment[];
  readonly type: IssueSeverity;
  readonly code: string;
  readonly key: string;
  readonly params: Record<string, unknown>;
};

/**
 * オブジェクトのスキーマに無い項目（未知の項目）の名前を受け取る。
 * 未知の項目があったオブジェクトごとに1回呼ばれる。
 *
 * @param path 未知の項目があったオブジェクトの位置。
 * @param keys 未知の項目名。
 */
export type UnknownKeysHandler = (path: readonly PathSegment[], keys: readonly string[]) => void;

/**
 * パース中の項目の位置と、動的な制約を決めるための情報。
 * - path: ルートからの自分の絶対パス
 * - values: ルートの入力（パース前の生の値）で、ルートがオブジェクトでなければ空。
 * - data: 呼び出し側が parse() に渡した付加情報。
 * - unknownKey: 外側のオブジェクトが指定した、未知の項目の扱い。
 * - onUnknownKeys: 呼び出し側がparse()に渡した、未知の項目名の受け取り先。
 */
export type ParseContext = {
  readonly path: PathSegment[];
  readonly values: Readonly<Record<string, unknown>>;
  readonly data: Readonly<Record<string, unknown>>;
  readonly unknownKey?: IssueSeverity | false;
  readonly onUnknownKeys?: UnknownKeysHandler;
};

export type Dynamic<T> = T | ((ctx: ParseContext) => T | undefined);

export function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
