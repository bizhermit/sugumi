import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatDate,
  formatDateTime,
  formatTime,
  fromDate,
  getAppTimeZone,
  parseDate,
  parseDateTime,
  parseTime,
  setAppTimeZone,
  toDate,
  toDateInputValue,
  toDateTimeInputValue,
  toTimeInputValue,
} from "../../../../src/lib/_shared/date.ts";

describe("アプリのタイムゾーン", () => {
  it("既定は`Asia/Tokyo`", () => {
    assert.equal(getAppTimeZone(), "Asia/Tokyo");
  });

  it("設定した値に変更される", (t) => {
    t.after(() => setAppTimeZone("Asia/Tokyo"));
    setAppTimeZone("UTC");
    assert.equal(getAppTimeZone(), "UTC");
  });

  it("不正なIDは例外をスローして、値を変更しない", (t) => {
    t.after(() => setAppTimeZone("Asia/Tokyo"));
    setAppTimeZone("UTC");
    assert.throws(() => setAppTimeZone("Tokyo"), RangeError);
    assert.equal(getAppTimeZone(), "UTC");
  });
});

describe("parseDate", () => {
  it("`YYYY-MM-DD`のみを許容し、存在しない日付は`undefined`", () => {
    assert.equal(parseDate("2024-02-29")?.toString(), "2024-02-29");
    assert.equal(parseDate("2023-02-29"), undefined);
    assert.equal(parseDate("2024-1-5"), undefined);
    assert.equal(parseDate("2024-01-15T09:30"), undefined);
  });
});

describe("parseDateTime", () => {
  it("タイムゾーンなしは指定のタイムゾーン（既定はアプリ）の時刻として処理する", () => {
    assert.equal(parseDateTime("2024-01-15T09:30")?.toString(), "2024-01-15T09:30:00+09:00[Asia/Tokyo]");
    assert.equal(parseDateTime("2024-01-15T09:30:15.5")?.millisecond, 500);
    assert.equal(parseDateTime("2024-01-15T09:30", "UTC")?.toString(), "2024-01-15T09:30:00+00:00[UTC]");
  });

  it("`Z`やオフセット付きはその時刻として処理し、指定のタイムゾーンに変換する", () => {
    assert.equal(parseDateTime("2024-01-15T00:00:00Z")?.toString(), "2024-01-15T09:00:00+09:00[Asia/Tokyo]");
    assert.equal(parseDateTime("2024-01-15T00:00:00.000+09:00")?.toString(), "2024-01-15T00:00:00+09:00[Asia/Tokyo]");
  });

  it("存在しない日時と想定外の形式は、`undefined`にする", () => {
    for (const text of [
      "2024-02-30T00:00",
      "2024-01-15T24:00",
      "2024-01-15",
      "2024-01-15 09:30",
      "2024-01-15T09:30[Asia/Tokyo]",
    ]) {
      assert.equal(parseDateTime(text), undefined, text);
    }
  });
});

describe("parseTime", () => {
  it("`HH:mm[:ss]`のみを許容する", () => {
    assert.equal(parseTime("09:30")?.toString(), "09:30:00");
    assert.equal(parseTime("23:59:59")?.second, 59);
    assert.equal(parseTime("24:00"), undefined);
    assert.equal(parseTime("09:30:60"), undefined);
    assert.equal(parseTime("9:30"), undefined);
  });
});

describe("`Date`との互換性", () => {
  it("`fromDate`は`Date`をアプリのタイムゾーンの日時に変換する", () => {
    const zoned = fromDate(new Date("2024-01-15T00:00:00Z"));
    assert.equal(zoned.toString(), "2024-01-15T09:00:00+09:00[Asia/Tokyo]");
  });

  it("`toDate`は日時を同じ瞬間の`Date`に変換する", () => {
    const zoned = Temporal.ZonedDateTime.from("2024-01-15T09:00:00+09:00[Asia/Tokyo]");
    assert.equal(toDate(zoned).getTime(), new Date("2024-01-15T00:00:00Z").getTime());
  });
});

describe("`input`の`value`", () => {
  it("`date`・`datetime-local`・`time`の`value`の形式にする", () => {
    assert.equal(toDateInputValue(Temporal.PlainDate.from("2024-01-05")), "2024-01-05");
    assert.equal(
      toDateTimeInputValue(Temporal.ZonedDateTime.from("2024-01-05T09:30:15[Asia/Tokyo]")),
      "2024-01-05T09:30",
    );
    assert.equal(toTimeInputValue(Temporal.PlainTime.from("09:30:15")), "09:30");
  });
});

describe("日付整形", () => {
  it("YYYY/MM/DD h:mm", () => {
    assert.equal(formatDate(Temporal.PlainDate.from("2024-01-05")), "2024/01/05");
    assert.equal(formatDateTime(Temporal.ZonedDateTime.from("2024-01-05T09:30[Asia/Tokyo]")), "2024/01/05 9:30");
    assert.equal(formatTime(Temporal.PlainTime.from("09:30")), "9:30");
  });
});
