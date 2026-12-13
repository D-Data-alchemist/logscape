import { LEVELS, LineParser, type Level } from "./parse";

export type Row = { line: number; time: number; level: Level; message: string; full: string };

/**
 * Every line, held in a few large typed arrays instead of a million objects.
 *
 *   bytes   the file exactly as it was, end to end
 *   starts  where each line begins in `bytes`
 *   times   one time per line, NaN if it has none
 *   levels  one number per line
 */
export class LogStore {
  bytes: Uint8Array;
  starts: Uint32Array;
  times: Float64Array;
  levels: Uint8Array;
  lines = 0;
  size = 0;
  firstTime = Infinity;
  lastTime = -Infinity;

  private parser = new LineParser();
  private decoder = new TextDecoder();
  private lineStart = 0; // the line still being received

  constructor(expectedBytes = 1 << 20) {
    const expectedLines = Math.max(1024, Math.ceil(expectedBytes / 80));
    this.bytes = new Uint8Array(expectedBytes);
    this.starts = new Uint32Array(expectedLines);
    this.times = new Float64Array(expectedLines);
    this.levels = new Uint8Array(expectedLines);
  }

  /** Add bytes as they arrive. A chunk may stop in the middle of a line. */
  append(chunk: Uint8Array): void {
    if (this.size + chunk.length > this.bytes.length) {
      this.bytes = grow(this.bytes, this.size + chunk.length);
    }
    this.bytes.set(chunk, this.size);
    let searchFrom = this.size;
    this.size += chunk.length;

    // Only search the part that holds data. The rest of the buffer is empty, and
    // searching it for every chunk made loading a million lines take 30 seconds.
    const filled = this.bytes.subarray(0, this.size);
    for (;;) {
      const newline = filled.indexOf(10, searchFrom);
      if (newline === -1) return;
      this.addLine(newline);
      searchFrom = newline + 1;
    }
  }

  /** The last line of a file often has no newline after it. */
  finish(): void {
    if (this.lineStart < this.size) {
      this.append(new Uint8Array([10]));
    }
  }

  private addLine(newline: number): void {
    if (this.lines === this.starts.length) {
      this.starts = grow(this.starts, this.lines + 1);
      this.times = grow(this.times, this.lines + 1);
      this.levels = grow(this.levels, this.lines + 1);
    }
    const { time, level } = this.parser.parse(this.bytes, this.lineStart, newline);
    this.starts[this.lines] = this.lineStart;
    this.times[this.lines] = time;
    this.levels[this.lines] = level;
    if (time < this.firstTime) this.firstTime = time;
    if (time > this.lastTime) this.lastTime = time;
    this.lines++;
    this.lineStart = newline + 1;
  }

  /** Where a line's text ends, without its newline. */
  end(line: number): number {
    const next = line + 1 < this.lines ? this.starts[line + 1] : this.lineStart;
    const end = next - 1;
    return end > this.starts[line] && this.bytes[end - 1] === 13 ? end - 1 : end; // \r\n
  }

  row(line: number): Row {
    const start = this.starts[line];
    const end = this.end(line);
    const { messageStart } = this.parser.parse(this.bytes, start, end);
    return {
      line,
      time: this.times[line],
      level: LEVELS[this.levels[line]],
      message: this.decoder.decode(this.bytes.subarray(messageStart, end)),
      full: this.decoder.decode(this.bytes.subarray(start, end)),
    };
  }

  /** Copy some lines into one block, each ending in a newline. */
  pack(lines: Uint32Array): Uint8Array<ArrayBuffer> {
    let size = 0;
    for (const line of lines) size += this.end(line) - this.starts[line] + 1;
    const packed = new Uint8Array(size);
    let at = 0;
    for (const line of lines) {
      const text = this.bytes.subarray(this.starts[line], this.end(line));
      packed.set(text, at);
      at += text.length;
      packed[at++] = 10;
    }
    return packed;
  }
}

/** A bigger copy. Doubling keeps the number of copies small. */
function grow<T extends Uint8Array | Uint32Array | Float64Array>(old: T, needed: number): T {
  const bigger = new (old.constructor as new (length: number) => T)(Math.max(old.length * 2, needed));
  bigger.set(old);
  return bigger;
}
