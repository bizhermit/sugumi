import type { Server, ServerResponse } from "node:http";
import { Server as NetServer } from "node:net";
import type { DataBase } from "../lib/db.ts";
import type { Logger } from "../lib/logger.ts";

export type ShutdownTargets = {
  /**
   * createServerStopper()が返す関数。
   */
  readonly stopServer: () => Promise<void>;
  readonly db: Pick<DataBase, "end">;
  readonly logger: Logger;
};

const SIGNALS = ["SIGTERM", "SIGINT"] as const;

/**
 * サーバーを停止する関数を返す。
 * 停止の時点で処理中の応答も把握しておくため、サーバーがリクエストを受け付ける前に呼ぶ。
 *
 * @returns 新しい接続を受け付けるのをやめ、処理中のリクエストに応答を送り終えてから接続を閉じる関数。すべての接続が閉じたら解決する。
 */
export function createServerStopper(server: Server): () => Promise<void> {
  const responses = new Set<ServerResponse>();

  function closeIdleConnections(): void {
    // NodeのcloseIdleConnections()は、end()を呼んだ応答の接続を、データを送り終えていなくても待機中として切る。
    // 送り終えていない応答が1つでもある間は呼ばず、その応答が終わったときに呼び直す。
    for (const res of responses) {
      if (res.writableEnded && !res.writableFinished) return;
    }
    server.closeIdleConnections();
  }

  server.on("request", (_req, res) => {
    responses.add(res);
    res.on("close", () => {
      responses.delete(res);
      // 停止を始めたあとに応答を終えた接続は、keepAliveTimeoutが過ぎるまで待機させずに閉じる。
      if (!server.listening) {
        closeIdleConnections();
      }
    });
  });

  return () =>
    new Promise((resolve, reject) => {
      // http.Serverのclose()は、受け付けをやめるのと同時にcloseIdleConnections()を呼ぶ。
      // 受け付けだけをやめるため、net.Serverのclose()を呼ぶ。
      NetServer.prototype.close.call(server, (err?: Error) => (err ? reject(err) : resolve()));
      closeIdleConnections();
    });
}

/**
 * 新しい接続を受け付けるのをやめ、処理中のリクエストが終わるのを待ってからDBを切断する。
 * 終わるまで待つだけで、時間の上限は設けない。
 *
 * @returns 終了コード: サーバーの停止かDBの切断に失敗したら1。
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
 * SIGTERMとSIGINTで終了処理を始め、終わったらプロセスを終了する。
 * timeoutMs以内に終わらなければ、処理中のリクエストを待たずに終了コード1で終了する。
 * 終了処理中にもう一度シグナルを受けた場合も、直ちに終了コード1で終了する。
 */
export function exitOnSignal(targets: ShutdownTargets, timeoutMs: number): void {
  const { logger } = targets;
  let shuttingDown = false;
  for (const signal of SIGNALS) {
    process.on(signal, () => {
      if (shuttingDown) {
        logger.error("終了処理中にシグナルを受信したため、直ちに終了します。", { signal });
        process.exit(1);
      }
      shuttingDown = true;
      logger.info("シグナルを受信しました。サーバーを停止します。", { signal });
      const deadline = setTimeout(() => {
        logger.error("終了処理が時間内に終わらないため、直ちに終了します。", { timeoutMs });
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
