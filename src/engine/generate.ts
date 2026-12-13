/**
 * Made-up logs for an imaginary shop. No real system, person or address is in here.
 * The same seed always gives the same lines.
 */

const SERVICES = ["checkout", "payments", "catalog", "auth", "delivery"];
const PATHS = ["/cart", "/orders", "/login", "/products", "/payments", "/addresses"];
const START = Date.UTC(2026, 0, 12, 6);
const SPAN = 24 * 3600 * 1000; // every set covers one day, however many lines it has

/** Two incidents, as parts of the day, so the chart has something to find. */
const INCIDENTS = [
  { from: 0.31, to: 0.35, service: "payments", message: "upstream timeout after 5000ms" },
  { from: 0.72, to: 0.78, service: "auth", message: "connection pool exhausted" },
];

export function* generate(count: number, seed = 1, batch = 5000): Generator<string> {
  const random = randomFrom(seed);
  const pick = <T>(items: T[]) => items[Math.floor(random() * items.length)];
  const id = () => Math.floor(random() * 0xffffffff).toString(16).padStart(8, "0");

  let lines: string[] = [];
  let second = -1;
  let prefix = "";
  for (let i = 0; i < count; i++) {
    // Formatting a full date is slow, so it is done once per second, not per line.
    const time = Math.floor(START + ((i + random()) / count) * SPAN);
    if (Math.floor(time / 1000) !== second) {
      second = Math.floor(time / 1000);
      prefix = new Date(second * 1000).toISOString().slice(0, 20);
    }
    const stamp = `${prefix}${String(time % 1000).padStart(3, "0")}Z`;
    const incident = INCIDENTS.find(({ from, to }) => i >= from * count && i < to * count);
    const roll = random();
    let line: string;

    if (incident && roll < 0.4) {
      line = `ERROR ${incident.service} ${incident.message} request=${id()} attempt=${1 + Math.floor(random() * 3)}`;
    } else if (roll > 0.995) {
      line = `ERROR ${pick(SERVICES)} unhandled exception request=${id()} code=E${1000 + Math.floor(random() * 40)}`;
    } else if (roll > 0.96) {
      line = `WARN ${pick(SERVICES)} slow query took ${500 + Math.floor(random() * 4000)}ms table=${pick(["orders", "users", "stock"])}`;
    } else if (roll > 0.8) {
      line = `DEBUG ${pick(SERVICES)} cache ${random() < 0.8 ? "hit" : "miss"} key=item:${Math.floor(random() * 90000)}`;
    } else {
      const status = random() < 0.97 ? 200 : 404;
      line = `INFO ${pick(SERVICES)} GET ${pick(PATHS)}/${Math.floor(random() * 9000)} ${status} ${Math.floor(5 + random() ** 4 * 800)}ms request=${id()}`;
    }
    lines.push(`${stamp} ${line}\n`);

    if (lines.length === batch || i === count - 1) {
      yield lines.join("");
      lines = [];
    }
  }
}

/** mulberry32: a tiny random number generator that can be repeated. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
