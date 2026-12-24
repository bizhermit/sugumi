import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT_DIR = fileURLToPath(new URL("../../../../", import.meta.url));

let executed = 0;

/**
 * ブラウザ向けのスクリプトを配信するときと同じように、バンドルして実行する。
 * `document`のようにブラウザにのみあるものは、呼び出す前に`globalThis`へ用意する。
 *
 * @param source TypeScriptのコード。
 *   `import`はリポジトリのルートからの相対パス（`./src/…`）で記述する。
 * @returns `source`が`export`した値。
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
  // 同じ内容の場合も毎回実行されるようにURLを変更する。
  const code = `${result.outputFiles[0]?.text ?? ""}\n// ${executed}`;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 実行するまで`export`の中身は判明しない。
  return (await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`)) as Record<
    string,
    unknown
  >;
}
