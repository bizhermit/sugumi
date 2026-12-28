const DEFAULT_TIMEOUT_MS = 5000;

export type Waiter = {
  /**
   * 待機中の`waitFor()`に、条件を再度判定させる。
   */
  readonly notify: () => void;
  /**
   * `find`が`undefined`以外の値を返却するまで待機する。
   * `find`は呼び出した時点と、`notify()`の度に実行する。
   *
   * @returns `find`が返却した値。
   *   `timeoutMs`が経過するまでに返却しなかった場合は、例外をスローする。
   */
  readonly waitFor: <T>(find: () => T | undefined, timeoutMs?: number) => Promise<T>;
};

/**
 * ログの出力やフックの呼び出しのように、レスポンスの受信より後に発生することを待機する部品を生成する。
 */
export function createWaiter(): Waiter {
  let check: (() => void) | undefined;
  return {
    notify: () => check?.(),
    waitFor: (find, timeoutMs = DEFAULT_TIMEOUT_MS) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          check = undefined;
          reject(new Error(`${timeoutMs}ミリ秒が経過しましたが、待機の条件を満たしませんでした。`));
        }, timeoutMs);
        check = () => {
          const found = find();
          if (found === undefined) return;
          clearTimeout(timer);
          check = undefined;
          resolve(found);
        };
        check();
      }),
  };
}
