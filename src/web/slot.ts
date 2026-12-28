export type Slot<T> = {
  readonly set: (req: Request, value: T) => void;
  readonly get: (req: Request) => T;
  readonly find: (req: Request) => T | undefined;
};

/**
 * リクエストごとの値の配置場所を生成する。
 * 値はリクエストに結び付く。リクエストが破棄された場合は、一緒に破棄される。
 *
 * @param name 値がない場合のエラーメッセージに出力する名前。
 * @returns 値の配置場所。
 *   - `set`: 値を設定する関数
 *   - `get`: 値を取得する関数。値が設定されていない場合は、例外をスローする。
 *   - `find`: 値を取得する関数。値が設定されていない場合は、`undefined`を返却する。
 */
export function slot<T>(name: string): Slot<T> {
  const values = new WeakMap<Request, { readonly value: T }>();
  return {
    set: (req, value) => {
      values.set(req, { value });
    },
    get: (req) => {
      const entry = values.get(req);
      if (entry == null) {
        throw new Error(`Slot[${name}]に値が設定されていません。`);
      }
      return entry.value;
    },
    find: (req) => {
      return values.get(req)?.value;
    },
  };
}
