import { createServer } from "node:http";
import { createApp } from "./web/app.ts";
import { ConfigError, loadConfig } from "./lib/config.ts";
import { createLogger } from "./lib/logger.ts";
import { routes } from "./routes.ts";
import { createDb } from "./lib/db.ts";
import { setAppTimeZone } from "./lib/_shared/date.ts";
import { createServerStopper, exitOnSignal } from "./web/shutdown.ts";
import { logAccess } from "./features/access-log.ts";

// `docker stop`が`SIGKILL`を送信するまでの猶予（既定10秒）より短くして、こちらの判断で終了コードを決定する。
const SHUTDOWN_TIMEOUT_MS = 8_000;

function loadConfigOrExit() {
  try {
    return loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      process.exit(1);
    }
    throw err;
  }
}

async function main() {
  const config = loadConfigOrExit();
  const logger = createLogger(config.log);
  setAppTimeZone(config.timeZone);

  const db = createDb(config.databaseUrl, logger);
  try {
    await db.query("SELECT 1");
  } catch (err) {
    logger.error("DBに接続できません。", { err });
    process.exit(1);
  }

  const server = createServer(
    { keepAliveTimeout: config.keepAliveTimeoutMs },
    createApp(
      routes,
      { logger, db, trustProxy: config.trustProxy, login: config.login, session: config.session },
      { onRequestEnd: logAccess },
    ),
  );
  server.on("error", (err) => {
    logger.error("サーバーの起動に失敗しました。", { err });
    process.exit(1);
  });
  server.listen(config.port, () => {
    logger.info("サーバーを起動しました。", { env: config.env, port: config.port });
  });

  exitOnSignal({ stopServer: createServerStopper(server), db, logger }, SHUTDOWN_TIMEOUT_MS);
}

await main();
