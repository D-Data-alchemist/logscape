import { LEVELS } from "./parse";
import type { LogStore } from "./store";

export const BUCKETS = 60;
const ERROR = LEVELS.indexOf("error");

export type HistogramData = { from: number; to: number; all: number[]; errors: number[] };

/** Counts lines in equal slices of time. */
export class Histogram {
  private all = new Uint32Array(BUCKETS);
  private errors = new Uint32Array(BUCKETS);
  from: number;
  to: number;

  constructor(from: number, to: number) {
    this.from = from;
    this.to = to;
  }

  add(store: LogStore, lines: Uint32Array): void {
    const scale = BUCKETS / (this.to - this.from);
    for (const line of lines) {
      const bucket = Math.floor((store.times[line] - this.from) * scale);
      if (!(bucket >= 0 && bucket < BUCKETS)) continue; // also skips lines with no time
      this.all[bucket]++;
      if (store.levels[line] === ERROR) this.errors[bucket]++;
    }
  }

  data(): HistogramData {
    return { from: this.from, to: this.to, all: [...this.all], errors: [...this.errors] };
  }
}
