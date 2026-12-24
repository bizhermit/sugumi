import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { ConfigError, loadConfig } from "../../../src/lib/config.ts";

describe("loadConfig", () => {
  it("開発環境向け既定値", () => {
    const config = loadConfig({ APP_DATABASE_URL: "postgres://app:app@db:5432/app" });
    assert.deepEqual(config, {
      env: "development",
      port: 3000,
      keepAliveTimeoutMs: 65 * 1000,
      databaseUrl: "postgres://app:app@db:5432/app",
      trustProxy: false,
      timeZone: "Asia/Tokyo",
      login: {
        maxFailedAttempts: 5,
        lockoutMs: 15 * 60 * 1000,
        addressMaxFailedAttempts: 20,
        addressWindowMs: 15 * 60 * 1000,
        addressBlockMs: 15 * 60 * 1000,
        deviceLifetimeMs: 90 * 24 * 60 * 60 * 1000,
      },
      session: {
        idleTimeoutMs: 30 * 60 * 1000,
        absoluteTimeoutMs: 12 * 60 * 60 * 1000,
      },
      log: {
        level: "debug",
        format: "pretty",
      },
    });
  });

  it("本番環境向け既定値", () => {
    const config = loadConfig({ NODE_ENV: "production", APP_DATABASE_URL: "postgres://app:app@db:5432/app" });
    assert.deepEqual(config, {
      env: "production",
      port: 3000,
      keepAliveTimeoutMs: 65 * 1000,
      databaseUrl: "postgres://app:app@db:5432/app",
      trustProxy: false,
      timeZone: "Asia/Tokyo",
      login: {
        maxFailedAttempts: 5,
        lockoutMs: 15 * 60 * 1000,
        addressMaxFailedAttempts: 20,
        addressWindowMs: 15 * 60 * 1000,
        addressBlockMs: 15 * 60 * 1000,
        deviceLifetimeMs: 90 * 24 * 60 * 60 * 1000,
      },
      session: {
        idleTimeoutMs: 30 * 60 * 1000,
        absoluteTimeoutMs: 12 * 60 * 60 * 1000,
      },
      log: {
        level: "info",
        format: "json",
      },
    });
  });

  it("指定した値を優先して使用する", () => {
    const config = loadConfig({
      NODE_ENV: "test",
      APP_PORT: "3003",
      APP_DATABASE_URL: "postgres://app:app@db:5432/app",
      APP_LOG_LEVEL: "warn",
      APP_LOG_FORMAT: "json",
    });
    assert.deepEqual(config, {
      env: "test",
      port: 3003,
      keepAliveTimeoutMs: 65 * 1000,
      databaseUrl: "postgres://app:app@db:5432/app",
      trustProxy: false,
      timeZone: "Asia/Tokyo",
      login: {
        maxFailedAttempts: 5,
        lockoutMs: 15 * 60 * 1000,
        addressMaxFailedAttempts: 20,
        addressWindowMs: 15 * 60 * 1000,
        addressBlockMs: 15 * 60 * 1000,
        deviceLifetimeMs: 90 * 24 * 60 * 60 * 1000,
      },
      session: {
        idleTimeoutMs: 30 * 60 * 1000,
        absoluteTimeoutMs: 12 * 60 * 60 * 1000,
      },
      log: {
        level: "warn",
        format: "json",
      },
    });
  });

  it("空白文字による未指定処理", () => {
    const config = loadConfig({
      NODE_ENV: "",
      APP_PORT: "",
      APP_DATABASE_URL: "postgres://app:app@db:5432/app",
      APP_LOG_LEVEL: "",
      APP_LOG_FORMAT: "",
    });
    assert.deepEqual(config, {
      env: "development",
      port: 3000,
      keepAliveTimeoutMs: 65 * 1000,
      databaseUrl: "postgres://app:app@db:5432/app",
      trustProxy: false,
      timeZone: "Asia/Tokyo",
      login: {
        maxFailedAttempts: 5,
        lockoutMs: 15 * 60 * 1000,
        addressMaxFailedAttempts: 20,
        addressWindowMs: 15 * 60 * 1000,
        addressBlockMs: 15 * 60 * 1000,
        deviceLifetimeMs: 90 * 24 * 60 * 60 * 1000,
      },
      session: {
        idleTimeoutMs: 30 * 60 * 1000,
        absoluteTimeoutMs: 12 * 60 * 60 * 1000,
      },
      log: {
        level: "debug",
        format: "pretty",
      },
    });
  });

  it("前後空白文字のトリム", () => {
    const config = loadConfig({
      APP_PORT: " 8000 ",
      APP_DATABASE_URL: "postgres://app:app@db:5432/app",
    });
    assert.equal(config.port, 8000);
  });

  it("不正値の検出", () => {
    assert.throws(
      () => {
        return loadConfig({
          NODE_ENV: "prod",
          APP_PORT: "-1",
          APP_LOG_LEVEL: "test",
          APP_LOG_FORMAT: "plain",
          APP_DATABASE_URL: "mysql://app:app@db/app",
        });
      },
      (err) => {
        assert.ok(err instanceof ConfigError);
        assert.equal(err.errors.length, 5);
        assert.match(err.errors[0] ?? "", /^NODE_ENV: /);
        assert.match(err.errors[1] ?? "", /^APP_PORT: /);
        assert.match(err.errors[2] ?? "", /^APP_LOG_LEVEL: /);
        assert.match(err.errors[3] ?? "", /^APP_LOG_FORMAT: /);
        assert.match(err.errors[4] ?? "", /^APP_DATABASE_URL: /);
        assert.match(err.message, /環境変数に不正な値が含まれています。/);
        return true;
      },
    );
  });

  for (const port of ["0", "65536", "-1", "1.5", "0x59", "80a"]) {
    it(`ポート番号無効: ${port}`, () => {
      assert.throws(
        () => loadConfig({ APP_PORT: port, APP_DATABASE_URL: "postgres://app:app@db:5432/app" }),
        ConfigError,
      );
    });
  }

  it("APP_TRUST_PROXY", () => {
    const base = { APP_DATABASE_URL: "postgres://app:app@db:5432/app" };
    assert.equal(loadConfig({ ...base, APP_TRUST_PROXY: "true" }).trustProxy, true);
    assert.equal(loadConfig({ ...base, APP_TRUST_PROXY: "false" }).trustProxy, false);
    assert.throws(() => loadConfig({ ...base, APP_TRUST_PROXY: "yes" }), ConfigError);
  });

  describe("APP_DATABASE_PASSWORD_FILE", () => {
    const dir = mkdtempSync(join(tmpdir(), "config-test-"));
    after(() => {
      rmSync(dir, { recursive: true });
    });

    function passwordFile(name: string, content: string): string {
      const path = join(dir, name);
      writeFileSync(path, content);
      return path;
    }

    it("ファイルのパスワードをURLに設定する", () => {
      const config = loadConfig({
        APP_DATABASE_URL: "postgres://app@db:5432/app?sslmode=verify-full",
        APP_DATABASE_PASSWORD_FILE: passwordFile("plain", "secret"),
      });
      assert.equal(config.databaseUrl, "postgres://app:secret@db:5432/app?sslmode=verify-full");
    });

    it("末尾の改行を除去する", () => {
      for (const [name, content] of [
        ["lf", "secret\n"],
        ["crlf", "secret\r\n"],
      ] as const) {
        const config = loadConfig({
          APP_DATABASE_URL: "postgres://app@db:5432/app",
          APP_DATABASE_PASSWORD_FILE: passwordFile(name, content),
        });
        assert.equal(config.databaseUrl, "postgres://app:secret@db:5432/app", name);
      }
    });

    it("URLで意味がある文字をエンコードする", () => {
      const config = loadConfig({
        APP_DATABASE_URL: "postgres://app@db:5432/app",
        APP_DATABASE_PASSWORD_FILE: passwordFile("symbols", "p@s:s/w%41 ?#"),
      });
      assert.equal(new URL(config.databaseUrl).host, "db:5432");
      assert.equal(decodeURIComponent(new URL(config.databaseUrl).password), "p@s:s/w%41 ?#");
    });

    it("URLにもパスワードがある場合はエラー", () => {
      assert.throws(
        () =>
          loadConfig({
            APP_DATABASE_URL: "postgres://app:app@db:5432/app",
            APP_DATABASE_PASSWORD_FILE: passwordFile("both", "secret"),
          }),
        (err) => {
          assert.ok(err instanceof ConfigError);
          assert.match(err.errors[0] ?? "", /^APP_DATABASE_PASSWORD_FILE: /);
          return true;
        },
      );
    });

    it("ファイルがない、または空の場合はエラー", () => {
      for (const path of [join(dir, "missing"), passwordFile("empty", "\n")]) {
        assert.throws(
          () => loadConfig({ APP_DATABASE_URL: "postgres://app@db:5432/app", APP_DATABASE_PASSWORD_FILE: path }),
          (err) => {
            assert.ok(err instanceof ConfigError);
            assert.match(err.errors[0] ?? "", /^APP_DATABASE_PASSWORD_FILE: /);
            // パスワードをエラーメッセージに出力しない。
            assert.doesNotMatch(err.message, /secret/);
            return true;
          },
          path,
        );
      }
    });
  });

  it("APP_KEEP_ALIVE_TIMEOUT_SECONDS", () => {
    const base = { APP_DATABASE_URL: "postgres://app:app@db:5432/app" };
    assert.equal(loadConfig({ ...base, APP_KEEP_ALIVE_TIMEOUT_SECONDS: "120" }).keepAliveTimeoutMs, 120 * 1000);
    for (const value of ["0", "1.5", "-1", "86401", "65s"]) {
      assert.throws(() => loadConfig({ ...base, APP_KEEP_ALIVE_TIMEOUT_SECONDS: value }), ConfigError, value);
    }
  });

  it("APP_TIMEZONE", () => {
    const base = { APP_DATABASE_URL: "postgres://app:app@db:5432/app" };
    assert.equal(loadConfig({ ...base, APP_TIMEZONE: "UTC" }).timeZone, "UTC");
    assert.throws(() => loadConfig({ ...base, APP_TIMEZONE: "Tokyo" }), ConfigError);
  });

  it("ログインとセッションの制限値", () => {
    const config = loadConfig({
      APP_DATABASE_URL: "postgres://app:app@db:5432/app",
      APP_LOGIN_MAX_FAILED_ATTEMPTS: "3",
      APP_LOGIN_LOCKOUT_MINUTES: "10",
      APP_LOGIN_ADDRESS_MAX_FAILED_ATTEMPTS: "50",
      APP_LOGIN_ADDRESS_WINDOW_MINUTES: "5",
      APP_LOGIN_ADDRESS_BLOCK_MINUTES: "60",
      APP_LOGIN_DEVICE_DAYS: "30",
      APP_SESSION_IDLE_MINUTES: "20",
      APP_SESSION_ABSOLUTE_HOURS: "8",
    });
    assert.deepEqual(config.login, {
      maxFailedAttempts: 3,
      lockoutMs: 10 * 60 * 1000,
      addressMaxFailedAttempts: 50,
      addressWindowMs: 5 * 60 * 1000,
      addressBlockMs: 60 * 60 * 1000,
      deviceLifetimeMs: 30 * 24 * 60 * 60 * 1000,
    });
    assert.deepEqual(config.session, { idleTimeoutMs: 20 * 60 * 1000, absoluteTimeoutMs: 8 * 60 * 60 * 1000 });
  });

  for (const name of [
    "APP_LOGIN_MAX_FAILED_ATTEMPTS",
    "APP_LOGIN_LOCKOUT_MINUTES",
    "APP_LOGIN_ADDRESS_MAX_FAILED_ATTEMPTS",
    "APP_LOGIN_ADDRESS_WINDOW_MINUTES",
    "APP_LOGIN_ADDRESS_BLOCK_MINUTES",
    "APP_LOGIN_DEVICE_DAYS",
    "APP_SESSION_IDLE_MINUTES",
    "APP_SESSION_ABSOLUTE_HOURS",
  ] as const) {
    it(`制限値は1以上の整数: ${name}`, () => {
      const base = { APP_DATABASE_URL: "postgres://app:app@db:5432/app" };
      assert.throws(() => loadConfig({ ...base, [name]: "0" }), ConfigError);
      assert.throws(() => loadConfig({ ...base, [name]: "1.5" }), ConfigError);
    });
  }

  it("設定オブジェクトの変更禁止", () => {
    const config = loadConfig({ APP_DATABASE_URL: "postgres://app:app@db:5432/app" });
    assert.ok(Object.isFrozen(config));
    assert.ok(Object.isFrozen(config.log));
    assert.ok(Object.isFrozen(config.login));
    assert.ok(Object.isFrozen(config.session));
  });
});
