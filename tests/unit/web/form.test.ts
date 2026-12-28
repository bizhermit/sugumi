import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLogger } from "../../../src/lib/logger.ts";
import { $object } from "../../../src/lib/_shared/schema/object.ts";
import { $string } from "../../../src/lib/_shared/schema/primitives.ts";
import { appSlot, type AppContext } from "../../../src/web/context.ts";
import { formSlot, validateRequestForm } from "../../../src/web/form.ts";

function request(entries: [string, string][]): { readonly req: Request; readonly records: Record<string, unknown>[] } {
  const req = new Request("http://localhost/", { method: "POST" });
  const form = new FormData();
  for (const [name, value] of entries) form.append(name, value);
  formSlot.set(req, form);
  const records: Record<string, unknown>[] = [];
  const logger = createLogger({
    level: "debug",
    format: "json",
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `createLogger`がJSONで出力した行であるため。
    write: (line) => void records.push(JSON.parse(line) as Record<string, unknown>),
  });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `validateRequestForm`は、`logger`のみを取得するため。
  appSlot.set(req, { logger } as AppContext);
  return { req, records };
}

describe("validateRequestForm", () => {
  it("リクエストのフォームを検証し、`data`を動的な制約に指定する", () => {
    const schema = $object({ code: $string({ required: (ctx) => ctx.data.needsCode === true }) });
    assert.equal(validateRequestForm(request([]).req, schema).ok, true);
    assert.equal(validateRequestForm(request([]).req, schema, { data: { needsCode: true } }).ok, false);
  });

  it("`logUnknownKeys`を指定しない場合は、スキーマにない項目がある場合もログを出力しない", () => {
    const { req, records } = request([["extra", "1"]]);
    assert.equal(validateRequestForm(req, $object({ name: $string() })).ok, true);
    assert.deepEqual(records, []);
  });

  it("`logUnknownKeys`が`true`の場合は、スキーマにない項目の名前を`warn`で1行出力する", () => {
    const { req, records } = request([
      ["name", "A"],
      ["a", "1"],
      ["b", "2"],
    ]);
    assert.equal(validateRequestForm(req, $object({ name: $string() }), { logUnknownKeys: true }).ok, true);
    assert.deepEqual(
      records.map((record) => [record.level, record.keys, record.count]),
      [["warn", ["a", "b"], 2]],
    );
  });

  it("`logUnknownKeys`が`true`の場合も、スキーマにない項目がない入力ではログを出力しない", () => {
    const { req, records } = request([["name", "A"]]);
    assert.equal(validateRequestForm(req, $object({ name: $string() }), { logUnknownKeys: true }).ok, true);
    assert.deepEqual(records, []);
  });

  it("ログに出力する項目名は先頭10件・各100文字に切り詰め、件数は全体の数を出力する", () => {
    const entries = Array.from({ length: 12 }, (_, i): [string, string] => [`${i}`.padEnd(150, "x"), "1"]);
    const { req, records } = request(entries);
    validateRequestForm(req, $object({ name: $string() }), { logUnknownKeys: true });
    assert.equal(records.length, 1);
    const keys = records[0]?.keys;
    assert.ok(Array.isArray(keys));
    assert.deepEqual(
      keys.map((key: unknown) => (typeof key === "string" ? key.length : undefined)),
      Array.from({ length: 10 }, () => 100),
    );
    assert.equal(records[0]?.count, 12);
  });
});
