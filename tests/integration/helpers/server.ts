import { createServer, type RequestListener } from "node:http";
import { routes as appRoutes } from "../../../src/routes.ts";
import { logAccess } from "../../../src/features/access-log.ts";
import { createApp, type AppHooks } from "../../../src/web/app.ts";
import type { RouteMap } from "../../../src/web/routes.ts";
import type { DataBase } from "../../../src/lib/db.ts";
import type { Logger } from "../../../src/lib/logger.ts";
import { TEST_LOGIN_LIMITS, TEST_SESSION_LIMITS } from "./limits.ts";
import { createTestLogger } from "./logger.ts";

export type TestServer = {
  readonly baseUrl: string;
  readonly close: () => Promise<void>;
};

/**
 * アプリを未使用のポートで起動する。
 *
 * @param hooks `createApp()`に指定するフック。
 *   省略した場合は、`src/main.ts`と同じく`logAccess()`でアクセスログを出力する。
 */
export async function startTestServer(
  db: DataBase,
  routes: RouteMap = appRoutes,
  logger: Logger = createTestLogger(),
  hooks: AppHooks = { onRequestEnd: logAccess },
): Promise<TestServer> {
  return await listenTestServer(
    createApp(
      routes,
      {
        logger,
        db,
        trustProxy: true,
        login: TEST_LOGIN_LIMITS,
        session: TEST_SESSION_LIMITS,
      },
      hooks,
    ),
  );
}

/**
 * リクエストハンドラーを未使用のポートで起動する。
 */
export async function listenTestServer(handler: RequestListener): Promise<TestServer> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address == null || typeof address !== "object") {
    throw new Error("サーバーのポートを取得できません。");
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
