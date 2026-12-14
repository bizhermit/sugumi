import assert from "node:assert/strict";
import { Agent, createServer, request, type Server, type ServerResponse } from "node:http";
import { connect, type Socket } from "node:net";
import { describe, it } from "node:test";
import { createLogger } from "../../../src/lib/logger.ts";
import { createServerStopper, shutdown } from "../../../src/web/shutdown.ts";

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
    const stopServer = createServerStopper(server);
    const baseUrl = await listen(server);
    const recordingDb = {
      end: () => {
        events.push("db.end");
        return Promise.resolve();
      },
    };
    const inFlight = fetch(baseUrl, { headers: { connection: "close" } });
    await started;
    const exitCode = await shutdown({ stopServer, db: recordingDb, logger });
    assert.equal((await inFlight).status, 200);
    assert.deepEqual(events, ["response", "db.end"]);
    assert.equal(exitCode, 0);
    await assert.rejects(fetch(baseUrl));
  });

  it("サーバーが起動していなくてもDBは切断し、1を返す", async () => {
    let ended = false;
    const recordingDb = {
      end: () => {
        ended = true;
        return Promise.resolve();
      },
    };
    const exitCode = await shutdown({ stopServer: createServerStopper(createServer()), db: recordingDb, logger });
    assert.equal(ended, true);
    assert.equal(exitCode, 1);
  });

  it("DBの切断に失敗したら1を返す", async () => {
    const server = createServer();
    const stopServer = createServerStopper(server);
    await listen(server);
    const failingDb = { end: () => Promise.reject(new Error("fail")) };
    assert.equal(await shutdown({ stopServer, db: failingDb, logger }), 1);
  });
});

function closed(socket: Socket): Promise<void> {
  return new Promise((resolve) => {
    socket.on("close", () => resolve());
  });
}

function canConnect(baseUrl: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(Number(new URL(baseUrl).port), "127.0.0.1");
    socket.on("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
  });
}

// 停止が接続を閉じなければ、テストはkeepAliveTimeoutが過ぎるまで終わらない。
describe("createServerStopper", { timeout: 10_000 }, () => {
  it("停止を始める前は、応答を終えた接続を閉じない", async () => {
    const server = createServer((_req, res) => res.end("ok"));
    const stopServer = createServerStopper(server);
    const baseUrl = await listen(server);
    const agent = new Agent({ keepAlive: true, maxSockets: 1 });
    const get = () =>
      new Promise<boolean>((resolve, reject) => {
        const req = request(baseUrl, { agent }, (res) => {
          res.resume();
          res.on("end", () => resolve(req.reusedSocket));
        });
        req.on("error", reject);
        req.end();
      });
    try {
      assert.equal(await get(), false);
      assert.equal(await get(), true);
    } finally {
      agent.destroy();
      await stopServer();
    }
  });

  it("待機中のkeep-alive接続は、すぐに閉じる", async () => {
    const server = createServer({ keepAliveTimeout: 60_000 }, (_req, res) => res.end("ok"));
    const stopServer = createServerStopper(server);
    const baseUrl = await listen(server);
    assert.equal((await fetch(baseUrl)).status, 200);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await stopServer();
  });

  it("処理中だったkeep-alive接続は、応答を送り終えたら閉じる", async () => {
    const { promise: started, resolve: markStarted } = Promise.withResolvers<void>();
    const server = createServer({ keepAliveTimeout: 60_000 }, (_req, res) => {
      markStarted();
      setTimeout(() => res.end("ok"), 50);
    });
    const stopServer = createServerStopper(server);
    const baseUrl = await listen(server);
    const inFlight = fetch(baseUrl);
    await started;
    await stopServer();
    assert.equal(await (await inFlight).text(), "ok");
  });

  it("リクエストを受信している途中だった接続は、応答を送り終えたら閉じる", async () => {
    const server = createServer({ keepAliveTimeout: 60_000 }, (_req, res) => res.end("ok"));
    const stopServer = createServerStopper(server);
    const baseUrl = await listen(server);
    let received = "";
    const socket = connect(Number(new URL(baseUrl).port), "127.0.0.1", () => {
      socket.write("GET / HTTP/1.1\r\nHost: localhost\r\n");
    });
    socket.on("data", (chunk) => {
      received += chunk.toString("latin1");
    });
    // サーバーがリクエストの前半を受け取るのを待つ。
    await new Promise((resolve) => setTimeout(resolve, 50));
    const stopped = stopServer();
    socket.write("\r\n");
    await closed(socket);
    await stopped;
    assert.match(received, /^HTTP\/1\.1 200 /);
    assert.match(received, /\r\n\r\nok$/);
  });

  describe("送信途中の応答がある場合", () => {
    // 受信を止めたクライアントにソケットのバッファに収まらない大きさを送り、送信途中の状態を作る。
    const SIZE = 16 * 1024 * 1024;

    async function startSending(): Promise<{
      readonly baseUrl: string;
      readonly stopServer: () => Promise<void>;
      readonly response: ServerResponse;
      readonly socket: Socket;
      readonly receivedBytes: () => number;
    }> {
      const { promise: ended, resolve: markEnded } = Promise.withResolvers<ServerResponse>();
      const server = createServer({ keepAliveTimeout: 60_000 }, (_req, res) => {
        res.writeHead(200, { "content-length": String(SIZE) });
        res.end(Buffer.alloc(SIZE));
        markEnded(res);
      });
      const stopServer = createServerStopper(server);
      const baseUrl = await listen(server);
      let bytes = 0;
      const socket = connect(Number(new URL(baseUrl).port), "127.0.0.1", () => {
        socket.write("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n");
      });
      socket.pause();
      socket.on("data", (chunk) => {
        bytes += chunk.length;
      });
      return { baseUrl, stopServer, response: await ended, socket, receivedBytes: () => bytes };
    }

    it("最後まで送ってから接続を閉じる", async () => {
      const { stopServer, response, socket, receivedBytes } = await startSending();
      assert.equal(response.writableEnded, true);
      assert.equal(response.writableFinished, false);
      const stopped = stopServer();
      socket.resume();
      await closed(socket);
      await stopped;
      assert.ok(receivedBytes() >= SIZE, `受信: ${receivedBytes()}バイト`);
    });

    it("停止を始めた時点で、新しい接続を受け付けなくなる", async () => {
      const { baseUrl, stopServer, socket } = await startSending();
      assert.equal(await canConnect(baseUrl), true);
      const stopped = stopServer();
      assert.equal(await canConnect(baseUrl), false);
      socket.resume();
      await stopped;
    });

    it("待機中の接続も、送り終えたときに閉じる", async () => {
      const { baseUrl, stopServer, socket } = await startSending();
      const idle = connect(Number(new URL(baseUrl).port), "127.0.0.1");
      await new Promise((resolve) => idle.on("connect", resolve));
      const stopped = stopServer();
      socket.resume();
      await Promise.all([closed(idle), stopped]);
    });
  });
});
