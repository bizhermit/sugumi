import type { Server } from "node:http";
import type { DataBase } from "../lib/db.ts";
import type { Logger } from "../lib/logger.ts";

export type ShutdownTargets = {
  readonly server: Server;
  readonly db: Pick<DataBase, "end">;
  readonly logger: Logger;
};

const SIGNALS = ["SIGTERM", "SIGINT"] as const;

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

/**
 * 新しい接続を受け付けるのをやめ、処理中のリクエストが終わるのを待ってからDBを切断する。
 * 終わるまで待つだけで、時間の上限は設けない。
 *
 * @returns 終了コード: サーバーの停止かDBの切断に失敗したら1。
 */
export async function shutdown({ server, db, logger }: ShutdownTargets): Promise<number> {
  let exitCode = 0;
  try {
    await closeServer(server);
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
