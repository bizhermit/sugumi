import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT_DIR = fileURLToPath(new URL("../../../../", import.meta.url));

let executed = 0;

/**
 * ブラウザ向けのスクリプトを、配信するときと同じようにバンドルして実行する。
 * documentなどブラウザにしかないものは、呼び出す前にglobalThisへ用意しておく。
 *
 * @param source TypeScriptのコード。importは、リポジトリのルートからの相対パス（./src/…）で書く。
 * @returns sourceがexportした値。
 */
export async function runClientScript(source: string): Promise<Record<string, unknown>> {
  const result = await build({
    stdin: { contents: source, resolveDir: ROOT_DIR, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    write: false,
    logLevel: "silent",
  });
  executed += 1;
  // 同じ内容でも毎回実行されるよう、URLを変える。
  const code = `${result.outputFiles[0]?.text ?? ""}\n// ${executed}`;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 実行するまで、exportの中身は分からない。
  return (await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`)) as Record<
    string,
    unknown
  >;
}
