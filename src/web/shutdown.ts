import type { Server, ServerResponse } from "node:http";
import { Server as NetServer } from "node:net";
import type { DataBase } from "../lib/db.ts";
import type { Logger } from "../lib/logger.ts";

export type ShutdownTargets = {
  /**
   * `createServerStopper()`が返却する関数。
   */
  readonly stopServer: () => Promise<void>;
  readonly db: Pick<DataBase, "end">;
  readonly logger: Logger;
};

const SIGNALS = ["SIGTERM", "SIGINT"] as const;

/**
 * サーバーを停止する関数を返却する。
 * 停止の時点で処理中の応答も把握するため、サーバーがリクエストを受信する前に呼び出す。
 *
 * @returns サーバーを停止する関数。
 *   新しい接続の受付を停止し、処理中のリクエストへの応答の送信が完了してから接続を切断する。
 *   全ての接続が切断された後に解決する。
 */
export function createServerStopper(server: Server): () => Promise<void> {
  const responses = new Set<ServerResponse>();

  function closeIdleConnections(): void {
    // Nodeの`closeIdleConnections()`は、`end()`を呼び出した応答の接続を待機中として切断する。データの送信が完了していない場合も切断する。
    // 送信が完了していない応答が1つでもある間は呼び出さず、その応答が完了したときに再度呼び出す。
    for (const res of responses) {
      if (res.writableEnded && !res.writableFinished) return;
    }
    server.closeIdleConnections();
  }

  server.on("request", (_req, res) => {
    responses.add(res);
    res.on("close", () => {
      responses.delete(res);
      // 停止を開始した後に応答が完了した接続は、`keepAliveTimeout`が経過するまで待機させずに切断する。
      if (!server.listening) {
        closeIdleConnections();
      }
    });
  });

  return () =>
    new Promise((resolve, reject) => {
      // `http.Server`の`close()`は受付の停止と同時に`closeIdleConnections()`を呼び出す。
      // 受付のみを停止するため、`net.Server`の`close()`を呼び出す。
      NetServer.prototype.close.call(server, (err?: Error) => (err ? reject(err) : resolve()));
      closeIdleConnections();
    });
}

/**
 * 新しい接続の受付を停止し、処理中のリクエストが完了するまで待機してからDBを切断する。
 * 完了するまで待機するのみで、時間の上限は設定しない。
 *
 * @returns 終了コード。
 *   - サーバーの停止かDBの切断に失敗した場合: 1
 *   - 上記以外の場合: 0
 */
export async function shutdown({ stopServer, db, logger }: ShutdownTargets): Promise<number> {
  let exitCode = 0;
  try {
    await stopServer();
  } catch (err) {
    exitCode = 1;
    logger.error("サーバーの停止に失敗しました。", { err });
  }
  try {
    await db.end();
  } catch (err) {
    exitCode = 1;
    logger.error("DBの切断に失敗しました。", { err });
  }
  return exitCode;
}

/**
 * `SIGTERM`と`SIGINT`で終了処理を開始し、完了した後にプロセスを終了する。
 * `timeoutMs`以内に完了しない場合は、処理中のリクエストの完了を待機せずに終了コード1で終了する。
 * 終了処理中に再度シグナルを受信した場合も、直ちに終了コード1で終了する。
 */
export function exitOnSignal(targets: ShutdownTargets, timeoutMs: number): void {
  const { logger } = targets;
  let shuttingDown = false;
  for (const signal of SIGNALS) {
    process.on(signal, () => {
      if (shuttingDown) {
        logger.error("終了処理中にシグナルを受信したため直ちに終了します。", { signal });
        process.exit(1);
      }
      shuttingDown = true;
      logger.info("シグナルを受信しました。サーバーを停止します。", { signal });
      const deadline = setTimeout(() => {
        logger.error("終了処理が時間内に完了しないため、直ちに終了します。", { timeoutMs });
        process.exit(1);
      }, timeoutMs);
      void shutdown(targets).then((exitCode) => {
        clearTimeout(deadline);
        if (exitCode === 0) {
          logger.info("サーバーを停止しました。");
        }
        process.exit(exitCode);
      });
    });
  }
}
