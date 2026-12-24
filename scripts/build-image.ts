/*
 * サーバー用イメージのビルド、エクスポートまたはレジストリへの登録、gitタグの作成を実行する。
 * > node scripts/build-image.ts <タグ>
 *
 * タグを指定しない場合は、対話形式の入力で取得する。
 * コミットしていない変更がある場合は、指定したタグを使用せずにコミットのハッシュをタグにする。gitタグは作成しない。
 */

import { execFile, spawn } from "node:child_process";
import { createWriteStream, readSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { createGzip } from "node:zlib";

const BAKE_FILE = "deploy/bake.hcl";
// `deploy/bake.hcl`の`IMAGE_PREFIX`と`deploy/server/*/compose.yaml`のイメージ名の既定値に一致させる。
const APP_NAME = "myapp";
// サーバーごとにエクスポートするイメージは、`deploy/server/<サーバー>/compose.yaml`が使用するイメージと一致させる。
// ファイル名の`<APP_NAME>-<サーバー>`は、その`compose.yaml`の`name`と一致させる。`deploy/server/deploy`が読み込むファイルを検索するために使用する。
const SERVER_IMAGES: Readonly<Record<string, readonly string[]>> = {
  lb: ["lb"],
  app: ["app"],
  db: ["db", "db-proxy", "migrate"],
};
const OUTPUT_DIR = "dist/server-images";
const TAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const IMAGE_PREFIX_PATTERN = /^[a-z0-9][a-z0-9._:/-]*[a-z0-9]$/;
const PLATFORMS = ["linux/amd64", "linux/arm64"];

const execFileAsync = promisify(execFile);

async function git(args: Array<string>) {
  const { stdout } = await execFileAsync("git", args).catch(() => {
    throw new Error(`失敗しました: git ${args.join(" ")}`);
  });
  return stdout.trim();
}

/**
 * 終了コードが0の場合は`true`を返却する。出力は端末にそのまま表示する。
 */
function run(command: string, args: Array<string>, env?: Record<string, string>) {
  return new Promise<boolean>((resolve) => {
    spawn(command, args, {
      stdio: "inherit",
      env: { ...process.env, ...env },
    }).on("close", (code) => {
      resolve(code === 0);
    });
  });
}

/**
 * 標準入力から読み込んだ1行の前後の空白を除去して返却する。EOFの場合は空文字を返却する。
 */
function prompt(message: string) {
  process.stdout.write(`${message}: `);
  const bytes: Array<number> = [];
  const buf = Buffer.alloc(1);
  while (readSync(0, buf, 0, 1, null) === 1 && buf[0] !== 0x0a) {
    bytes.push(buf[0]!);
  }
  return Buffer.from(bytes).toString().replace(/\r$/, "").trim();
}

function confirm(message: string) {
  return prompt(`${message} [y/N]`).toLowerCase() === "y";
}

function fail(...messages: Array<string>): never {
  messages.forEach((m) => console.error(m));
  process.exit(1);
}

async function save(images: readonly string[], output: string) {
  const child = spawn("docker", ["save", ...images], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const saved = new Promise<boolean>((resolve) => child.on("close", (code) => resolve(code === 0)));
  await pipeline(child.stdout, createGzip(), createWriteStream(output));
  if (!(await saved)) {
    throw new Error(`イメージのエクスポートに失敗しました: ${output}`);
  }
}

async function main() {
  // --- タグの決定 ---
  const hash = await git(["rev-parse", "--short", "HEAD"]);
  let tag = process.argv[2]?.trim() ?? "";
  let createTag = tag !== "";

  const changes = await git(["status", "--porcelain"]);
  if (changes === "") {
    if (tag === "") {
      const inputReleaseTag = prompt(`タグを入力してください（未入力: ${hash}）`);
      if (inputReleaseTag === "") {
        tag = hash;
        createTag = false;
      } else {
        tag = inputReleaseTag;
        createTag = true;
      }
    }
  } else {
    if (!confirm("コミットしていない変更があります。続行しますか？")) {
      fail("処理を中止しました。");
    }
    console.warn(`未コミットがあるため、タグはハッシュ（${hash}）でビルドします。`);
    tag = hash;
    createTag = false;
  }

  if (!TAG_PATTERN.test(tag)) {
    fail(
      "タグに使用できない名前です。",
      "  半角英数字で始まる1~128文字にしてください。半角英数字と記号（._-）のみ使用できます。",
      `: ${tag}`,
    );
  }

  if (createTag) {
    const exists = await execFileAsync("git", ["rev-parse", "--quiet", "--verify", `refs/tags/${tag}`]).then(
      () => true,
      () => false,
    );
    if (exists) {
      fail(`既にタグが存在します: ${tag}`);
    }
  }

  // --- 配布方法とCPUの入力 ---
  const registryPrefix = prompt(
    "レジストリに登録する場合は、レジストリを含むイメージ名を入力してください（例: registry.example.com/myapp | 未入力: ファイルに保存）",
  );
  if (registryPrefix !== "" && !IMAGE_PREFIX_PATTERN.test(registryPrefix)) {
    fail(
      "イメージ名に使用できない名前です。",
      "  半角英小文字と数字、記号（._:/-）のみ使用できます。",
      `: ${registryPrefix}`,
    );
  }
  const push = registryPrefix !== "";
  const prefix = push ? registryPrefix : APP_NAME;

  const platform = prompt(`サーバーのCPUを入力してください（${PLATFORMS.join(" | ")} | 未入力: このマシンと同じ）`);
  if (platform !== "" && !PLATFORMS.includes(platform)) {
    fail(`${PLATFORMS.join(" | ")}のいずれかを指定してください: ${platform}`);
  }

  // --- 内容の確認 ---
  console.log("イメージをビルドします。");
  console.log(`  イメージ: ${prefix}/{${Object.values(SERVER_IMAGES).flat().join(",")}}:${tag}`);
  console.log(`  配布方法: ${push ? "レジストリに登録" : `ファイルに保存（${OUTPUT_DIR}/）`}`);
  console.log(`  CPU: ${platform === "" ? "作業中のマシンと同じ" : platform}`);
  console.log(`  gitタグの作成: ${createTag ? "する" : "しない"}`);
  if (!confirm("よろしいですか？")) {
    console.log("処理を中止しました。");
    process.exit(0);
  }

  // --- gitタグの作成 ---
  if (createTag) {
    await git(["tag", "--annotate", "--message", tag, tag]);
  }

  // --- ビルドとエクスポート ---
  const outputs: string[] = [];
  try {
    const bakeArgs = ["buildx", "bake", "-f", BAKE_FILE, push ? "--push" : "--load"];
    if (platform !== "") {
      bakeArgs.push("--set", `*.platform=${platform}`);
    }
    if (!(await run("docker", bakeArgs, { IMAGE_PREFIX: prefix, IMAGE_TAG: tag }))) {
      throw new Error("イメージのビルドに失敗しました。");
    }

    if (!push) {
      await mkdir(OUTPUT_DIR, { recursive: true });
      const saved = await Promise.all(
        Object.entries(SERVER_IMAGES).map(async ([server, names]) => {
          const output = `${OUTPUT_DIR}/${APP_NAME}-${server}-${tag}.tar.gz`;
          await save(
            names.map((name) => `${prefix}/${name}:${tag}`),
            output,
          );
          return output;
        }),
      );
      outputs.push(...saved);
    }
  } catch (e) {
    if (createTag) {
      await git(["tag", "--delete", tag]);
    }
    throw e;
  }

  // --- ビルドしたイメージの表示 ---
  if (push) {
    console.log("イメージをレジストリに登録しました。各サーバーの.envに次の値を設定してください。");
    console.log(`  IMAGE_PREFIX=${prefix}`);
    console.log(`  IMAGE_TAG=${tag}`);
  } else {
    console.log("イメージをビルドしました。");
    outputs.forEach((output) => console.log(`  ${output}`));
  }

  // --- gitタグのpush ---
  if (createTag) {
    await git(["push", "origin", `refs/tags/${tag}`]);
    console.log(`タグをpushしました: ${tag}`);
  }
}

if (import.meta.main) {
  await main();
}
