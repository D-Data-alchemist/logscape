/**
 * Runs someone's regular expression, and nothing else. Some patterns can take
 * longer than anyone will wait, and JavaScript can't interrupt one. Keeping them
 * here means this worker can be thrown away without losing the logs.
 */
import type { RegexRequest } from "./protocol";

const decoder = new TextDecoder();
let pattern: RegExp;

onmessage = ({ data }: MessageEvent<RegexRequest>) => {
  if ("pattern" in data) {
    pattern = new RegExp(data.pattern, "i");
    return;
  }
  const lines = decoder.decode(data.packed).split("\n");
  lines.pop(); // every line ends in a newline, so there is an empty one at the end
  const matched = Uint8Array.from(lines, (line) => (pattern.test(line) ? 1 : 0));
  postMessage(matched, { transfer: [matched.buffer] });
};
