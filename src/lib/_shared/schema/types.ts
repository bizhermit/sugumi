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
 * オブジェクトのスキーマにない項目（未知の項目）の名前を取得する。
 * 未知の項目があったオブジェクトごとに`parse()`が1回呼び出す。
 *
 * @param path 未知の項目があったオブジェクトの位置。
 * @param keys 未知の項目名。
 */
export type UnknownKeysHandler = (path: readonly PathSegment[], keys: readonly string[]) => void;

/**
 * パース中の項目ごとにスキーマへ指定する情報。
 */
export type ParseContext = {
  /**
   * ルートからの自分の絶対パス。
   */
  readonly path: PathSegment[];
  /**
   * ルートの入力（パース前の生の値）。ルートがオブジェクトでない場合は、空のオブジェクトを設定する。
   */
  readonly values: Readonly<Record<string, unknown>>;
  /**
   * 呼び出し側が`parse()`に指定した付加情報。
   */
  readonly data: Readonly<Record<string, unknown>>;
  /**
   * 親のオブジェクトから継承した`unknownKey`の指定。
   */
  readonly unknownKey?: IssueSeverity | false;
  /**
   * 未知の項目名の通知先として呼び出し側が`parse()`に指定した関数。
   */
  readonly onUnknownKeys?: UnknownKeysHandler;
};

export type Dynamic<T> = T | ((ctx: ParseContext) => T | undefined);

/**
 * `value`の型の名前を返却する。
 *
 * @returns 型の名前。
 *   - `null`の場合: `"null"`
 *   - 配列の場合: `"array"`
 *   - 上記以外の場合: `typeof`の値
 */
export function typeOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}
