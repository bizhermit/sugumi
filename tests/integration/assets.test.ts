import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createDb } from "../../src/lib/db.ts";
import type { AssetManifest } from "../../src/web/assets.ts";
import { assetUrl } from "../../src/web/_shared/asset-url.ts";
import { I18N_ASSETS_DIRECTORY, I18N_VERSION_META_NAME } from "../../src/web/_shared/i18n.ts";
import { createTestLogger } from "./helpers/logger.ts";
import { startTestServer, type TestServer } from "./helpers/server.ts";

const PUBLIC_DIR = fileURLToPath(new URL("../../public/", import.meta.url));
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- scripts/build-assets.tsがAssetManifestの形で書き出している。
const MANIFEST = JSON.parse(readFileSync(new URL("../../assets.json", import.meta.url), "utf8")) as AssetManifest;
const FILES = Object.entries(MANIFEST.files);

function contentVersion(name: string): string {
  return createHash("sha256")
    .update(readFileSync(join(PUBLIC_DIR, name)))
    .digest("hex")
    .slice(0, 16);
}

describe("scripts/build-assets.ts: dist/assets.json", () => {
  it("dist/public/のすべてのファイルを載せる", () => {
    const names = readdirSync(PUBLIC_DIR, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => relative(PUBLIC_DIR, join(entry.parentPath, entry.name)).split(sep).join("/"));
    assert.deepEqual(new Set(FILES.map(([name]) => name)), new Set(names));
  });

  it("言語リソースのversionはすべてi18nVersionにし、それ以外のversionは内容から計算した値にする", () => {
    const i18n = FILES.filter(([name]) => name.startsWith(I18N_ASSETS_DIRECTORY));
    const others = FILES.filter(([name]) => !name.startsWith(I18N_ASSETS_DIRECTORY));
    assert.ok(i18n.length > 0);
    assert.ok(others.length > 0);
    for (const [name, version] of i18n) {
      assert.equal(version, MANIFEST.i18nVersion, name);
    }
    for (const [name, version] of others) {
      assert.equal(version, contentVersion(name), name);
    }
  });
});

describe("アセットの配信", () => {
  let server: TestServer;

  before(async () => {
    // DBを使用しないため繋がらないURLを使用する
    server = await startTestServer(createDb("postgres://localhost/unused", createTestLogger()));
  });

  after(async () => {
    await server.close();
  });

  it("ページには、dist/assets.jsonのversionを付けたURLとi18nVersionを出す", async () => {
    const html = await (await fetch(`${server.baseUrl}/login`)).text();
    const name = "features/global.css";
    assert.ok(html.includes(`href="${assetUrl(name, MANIFEST.files[name] ?? "")}"`));
    assert.ok(html.includes(`<meta name="${I18N_VERSION_META_NAME}" content="${MANIFEST.i18nVersion}"`));
  });

  it("dist/assets.jsonのversionのURLは、versionをETagにしてキャッシュできる形で配信する", async () => {
    await Promise.all(
      FILES.map(async ([name, version]) => {
        const res = await fetch(`${server.baseUrl}${assetUrl(name, version)}`);
        assert.equal(res.status, 200, name);
        assert.equal(res.headers.get("etag"), `"${version}"`, name);
        assert.match(res.headers.get("cache-control") ?? "", /immutable/, name);
        assert.deepEqual(Buffer.from(await res.arrayBuffer()), readFileSync(join(PUBLIC_DIR, name)), name);
      }),
    );
  });

  it("If-None-Matchがversionと一致すれば304を返し、一致しなければ内容を返す", async () => {
    await Promise.all(
      FILES.map(async ([name, version]) => {
        const url = `${server.baseUrl}${assetUrl(name, "0000000000000000")}`;
        const same = await fetch(url, { headers: { "if-none-match": `"${version}"` } });
        assert.equal(same.status, 304, name);
        const changed = await fetch(url, { headers: { "if-none-match": '"0000000000000000"' } });
        assert.equal(changed.status, 200, name);
      }),
    );
  });
});
