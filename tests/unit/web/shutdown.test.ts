import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { describe, it } from "node:test";
import { createLogger } from "../../../src/lib/logger.ts";
import { shutdown } from "../../../src/web/shutdown.ts";

const logger = createLogger({
  level: "error",
  format: "json",
  write: () => {
    // テストのため出力しない
  },
});

function listen(server: Server): Promise<string> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      assert.ok(address != null && typeof address === "object");
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}

describe("shutdown", () => {
  it("処理中のリクエストが終わるのを待ってからDBを切断し、0を返す", async () => {
    const events: string[] = [];
    const { promise: started, resolve: markStarted } = Promise.withResolvers<void>();
    const server = createServer((_req, res) => {
      markStarted();
      setTimeout(() => {
        events.push("response");
        res.end("ok");
      }, 50);
    });
    const baseUrl = await listen(server);
    const db = {
      end: () => {
        events.push("db.end");
        return Promise.resolve();
      },
    };
    const inFlight = fetch(baseUrl, { headers: { connection: "close" } });
    await started;
    const exitCode = await shutdown({ server, db, logger });
    assert.equal((await inFlight).status, 200);
    assert.deepEqual(events, ["response", "db.end"]);
    assert.equal(exitCode, 0);
    await assert.rejects(fetch(baseUrl));
  });

  it("待機中のkeep-alive接続は切って停止する", async () => {
    const server = createServer((_req, res) => res.end("ok"));
    const baseUrl = await listen(server);
    assert.equal((await fetch(baseUrl)).status, 200);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const exitCode = await shutdown({ server, db: { end: () => Promise.resolve() }, logger });
    assert.equal(exitCode, 0);
  });

  it("サーバーが起動していなくてもDBは切断し、1を返す", async () => {
    let ended = false;
    const db = {
      end: () => {
        ended = true;
        return Promise.resolve();
      },
    };
    const exitCode = await shutdown({ server: createServer(), db, logger });
    assert.equal(ended, true);
    assert.equal(exitCode, 1);
  });

  it("DBの切断に失敗したら1を返す", async () => {
    const server = createServer();
    await listen(server);
    const db = { end: () => Promise.reject(new Error("fail")) };
    assert.equal(await shutdown({ server, db, logger }), 1);
  });
});
