import { describe, expect, it } from "vitest";
import { filterLines, NO_FILTER, type Filter } from "../src/engine/filter";
import { generate } from "../src/engine/generate";
import { BUCKETS, Histogram } from "../src/engine/histogram";
import { LEVELS, LineParser } from "../src/engine/parse";
import { LogStore } from "../src/engine/store";
import { readFilter, writeFilter } from "../src/engine/url";

const encode = (text: string) => new TextEncoder().encode(text);

function storeOf(text: string, chunk = Infinity): LogStore {
  const store = new LogStore(0);
  const bytes = encode(text);
  for (let at = 0; at < bytes.length; at += chunk) store.append(bytes.subarray(at, at + chunk));
  store.finish();
  return store;
}

function parse(line: string) {
  const bytes = encode(line);
  const { time, level, messageStart } = new LineParser().parse(bytes, 0, bytes.length);
  return { time, level: LEVELS[level], message: new TextDecoder().decode(bytes.subarray(messageStart)) };
}

const find = (store: LogStore, filter: Partial<Filter>) => [
  ...filterLines(store, { ...NO_FILTER, ...filter }, 0, store.lines),
];

describe("parsing", () => {
  const noon = Date.UTC(2026, 0, 31, 12);

  it.each([
    ["2026-01-31T12:00:00.250Z ERROR api failed", noon + 250, "error", "api failed"],
    ["2026-01-31 12:00:00,250 [WARN] slow", noon + 250, "warn", "slow"],
    ["[2026-01-31T12:00:00Z] info: ready", noon, "info", "ready"],
    ["2026-01-31T13:00:00+01:00 DEBUG x", noon, "debug", "x"],
    ["2026-01-31T12:00:00.123456Z CRITICAL x", noon + 123, "error", "x"],
    ["2026-01-31T12:00:00Z no level here", noon, "other", "no level here"],
    ["2026-01-31T12:00:00Z api ERROR failed", noon, "error", "api ERROR failed"],
    ["plain text", NaN, "other", "plain text"],
    ["", NaN, "other", ""],
  ])("%s", (line, time, level, message) => {
    expect(parse(line)).toEqual({ time, level, message });
  });

  it("does not read levels out of longer words", () => {
    expect(parse("information about terrors").level).toBe("other");
  });

  it("does not accept impossible dates", () => {
    expect(parse("2026-13-31T12:00:00Z INFO x").time).toBeNaN();
  });
});

describe("storing", () => {
  const text = "first\r\nsecond é\n\nlast without a newline";

  it.each([1, 2, 7, 1000])("gives the same lines in chunks of %i bytes", (chunk) => {
    const store = storeOf(text, chunk);
    expect(Array.from({ length: store.lines }, (_, i) => store.row(i).full)).toEqual([
      "first", "second é", "", "last without a newline",
    ]);
  });

  it("holds an empty file", () => {
    expect(storeOf("").lines).toBe(0);
  });

  it("packs chosen lines for the regex worker", () => {
    const packed = storeOf(text).pack(new Uint32Array([0, 2, 3]));
    expect(new TextDecoder().decode(packed)).toBe("first\n\nlast without a newline\n");
  });
});

describe("filtering", () => {
  const store = storeOf(
    [
      "2026-01-01T00:00:00Z INFO Order placed",
      "2026-01-01T00:01:00Z ERROR order FAILED at café",
      "2026-01-01T00:02:00Z WARN slow",
      "no time or level, order",
    ].join("\n"),
  );

  it("finds text in any case", () => {
    expect(find(store, { text: "ORDER" })).toEqual([0, 1, 3]);
    expect(find(store, { text: "café" })).toEqual([1]);
    expect(find(store, { text: "missing" })).toEqual([]);
  });

  it("does not find text that runs over the end of a line", () => {
    expect(find(store, { text: "placed\n2026" })).toEqual([]);
  });

  it("filters by level", () => {
    expect(find(store, { levels: ["error", "warn"] })).toEqual([1, 2]);
    expect(find(store, { levels: ["other"] })).toEqual([3]);
  });

  it("includes the start of a time range but not the end", () => {
    const from = Date.UTC(2026, 0, 1);
    expect(find(store, { from, to: from + 120_000 })).toEqual([0, 1]);
  });

  it("combines filters", () => {
    expect(find(store, { text: "order", levels: ["error"] })).toEqual([1]);
  });

  it("agrees with a simple string search on generated logs", () => {
    const text = [...generate(3000)].join("");
    const lines = text.trimEnd().split("\n");
    for (const needle of ["timeout", "GET /cart", "e1", "ERROR", "z"]) {
      const expected = lines.flatMap((line, i) => (line.toLowerCase().includes(needle.toLowerCase()) ? [i] : []));
      expect(find(storeOf(text), { text: needle })).toEqual(expected);
    }
  });
});

describe("histogram", () => {
  it("counts every line once and errors separately", () => {
    const store = storeOf([...generate(5000)].join(""));
    const histogram = new Histogram(store.firstTime, store.lastTime + 1);
    histogram.add(store, filterLines(store, NO_FILTER, 0, store.lines));
    const { all, errors } = histogram.data();
    const sum = (counts: number[]) => counts.reduce((a, b) => a + b, 0);
    expect(all).toHaveLength(BUCKETS);
    expect(sum(all)).toBe(5000);
    expect(sum(errors)).toBe(find(store, { levels: ["error"] }).length);
  });
});

describe("generated logs", () => {
  it("are repeatable, in time order, and fully understood by the parser", () => {
    const text = [...generate(2000)].join("");
    expect([...generate(2000)].join("")).toBe(text);
    const store = storeOf(text);
    expect(store.lines).toBe(2000);
    expect(store.levels.subarray(0, 2000)).not.toContain(0);
    const times = store.times.subarray(0, 2000);
    expect(times.every((time, i) => i === 0 || time >= times[i - 1])).toBe(true);
  });
});

describe("filters in the URL", () => {
  it("come back the same", () => {
    const filter: Filter = { text: "a+b & c=é", regex: true, levels: ["warn", "error"], from: 1000, to: 2000 };
    expect(readFilter(writeFilter("", filter))).toEqual(filter);
  });

  it("leave other parameters alone and drop nonsense", () => {
    expect(writeFilter("?lines=5", NO_FILTER)).toBe("lines=5");
    expect(readFilter("?levels=loud&from=yesterday")).toEqual(NO_FILTER);
  });
});
