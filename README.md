# logscape

logscape searches and filters up to a million log lines in the browser without
freezing the page. It makes realistic fake logs on your device, or opens a log file
from your computer without uploading it. Every timing it shows was measured while
you used it.

![logscape showing a million generated lines filtered for "timeout"](portfolio/screenshot.png)

The generated logs are made up. They describe an imaginary shop, not a real system.

## Run it

I ran these on Windows with Node 24:

```sh
npm install
npm test          # 38 tests
npm run dev       # http://localhost:4150
npm run build     # writes demo/dist
```

Add `?lines=1000000` to the address for a million lines. `npm run preview` serves the
build. I checked the build with my own small static server instead, so I haven't run
that command myself.

Keys in the grid: arrow keys, Page Up, Page Down, Home and End move. Enter opens the
whole line, and Escape closes it. In the chart, the arrow keys move between bars, and
Enter zooms to that time.

## How the code works

Two workers do the heavy work. The page only ever holds about 130 rows.

### One search, step by step

Say you type `timeout` with a million lines loaded.

1. The input changes `filter` in [src/ui/App.tsx](src/ui/App.tsx). The filter is written
   to the address bar, so a reload or a shared link shows the same view.
2. [src/ui/useLogs.ts](src/ui/useLogs.ts) gives the search a new number and posts it to
   the log worker. Anything that still arrives for an older number is ignored.
3. In [src/worker/log.worker.ts](src/worker/log.worker.ts), `runFilter` goes through
   the lines in slices of 20,000. `filterLines` in [src/engine/filter.ts](src/engine/filter.ts)
   checks the level, the time and then the text, straight on the raw bytes.
4. After each slice the worker sends a batch: how many lines matched so far, the chart
   counts and, the first time, the first 100 rows. Then it reads any new messages. If
   you have typed something else, the old search stops there.
5. [src/ui/LogGrid.tsx](src/ui/LogGrid.tsx) works out which rows are on screen and asks
   for them. The worker turns just those lines into text.
6. A regular expression goes one step further. Lines that pass the other filters are
   copied to [src/worker/regex.worker.ts](src/worker/regex.worker.ts), and
   [src/worker/regexRunner.ts](src/worker/regexRunner.ts) ends that worker if one
   slice takes over 2 seconds.

### Loading

The generator in [src/engine/generate.ts](src/engine/generate.ts), or a file stream, gives
chunks of bytes. `append` in [src/engine/store.ts](src/engine/store.ts) adds each chunk
and finds the new lines. [src/engine/parse.ts](src/engine/parse.ts) reads each line's
time and level without turning it into a string.

### Folders

```
src/engine/   plain TypeScript with no browser parts: parsing, storing, filtering,
              chart counts, scroll mapping, the URL. This is what the tests cover.
src/worker/   the log worker, the regex worker, and the messages between them
src/ui/       React components and hooks
tests/        Vitest tests
demo/dist/    the build. For this project the demo is the app.
portfolio/    screenshot and write-up
```

### The hard parts

**Storing a million lines cheaply.** From [src/engine/store.ts](src/engine/store.ts):

```ts
bytes: Uint8Array;
starts: Uint32Array;
times: Float64Array;
levels: Uint8Array;
```

The file is kept as raw bytes. Each line gets three numbers: where it starts, its time
and its level. That is 13 bytes a line, instead of a JavaScript object with several
strings. Filtering by level or time only reads these arrays.

**Stopping a regular expression that never ends.** From [src/worker/regexRunner.ts](src/worker/regexRunner.ts):

```ts
const timer = setTimeout(() => this.stop(new TooSlow()), this.limit);
```

Some patterns, like `^(.*)*!$`, can take longer than anyone will wait. JavaScript can't
interrupt one, but a page can end a whole worker. So patterns run in a worker that
holds nothing else. If the timer fires, that worker is ended and the logs are safe in
the other one.

**Scrolling a million rows.** From [src/engine/scroll.ts](src/engine/scroll.ts):

```ts
} else if (scaled && Math.abs(moved) <= this.viewport) {
  this.position = this.clamp(this.position + moved);
} else {
  this.position = this.barRange > 0 ? this.clamp((top / this.barRange) * this.fullRange) : 0;
}
```

A million 28px rows is 28 million pixels. That is more than some browsers allow for
one element, so the scrollbar covers at most 8 million pixels. Small movements, like
the mouse wheel, move the list by the same number of pixels, so no row is skipped.
Large ones, like dragging the scrollbar, jump to the same place in proportion. When
scrolling stops, the scrollbar is moved back in step.

## Why I chose these tools

| Tool | What it does here | Why I chose it | What I gave up | Alternative |
|---|---|---|---|---|
| TypeScript | All the code | Message types between the page and the workers are checked on both sides | A build step | Plain JavaScript |
| React | The page | The controls and their state are simple to write. It never sees more than about 130 rows | The whole app is 73 KB of gzipped script, mostly React | Plain DOM code, as in my grid |
| Vite | Dev server and build | Workers are built with `new URL(..., import.meta.url)` and no extra setup | One more tool | esbuild alone |
| Web Workers | Loading, filtering, regex | The only way to do seconds of work without freezing the page | Data has to be copied between threads | `SharedArrayBuffer`, which needs special server headers that a static host may not send |
| Typed arrays | Storing the lines | Little memory and fast loops | Code that works with byte positions | An array of objects |
| My own grid | Showing rows | I needed control of the scrollbar beyond the browser's height limit | Code I had to write and test | A library such as TanStack Virtual |
| Vitest | Tests | Runs the same TypeScript and understands Vite's setup | Nothing I missed | Node's own test runner |

There is no server and no database. Everything stays in the browser tab.

## Mistakes I made

The full notes are in [BUILD_LOG.md](BUILD_LOG.md).

1. **Loading a million lines took 30 to 40 seconds.** For every chunk, the search for
   the next newline ran through the empty end of a 90 MB buffer. I first made the
   generator faster, which didn't help. Timing parsing on its own found the cause. Now
   it searches only the filled part, and loading takes about 7 seconds.
2. **My slow pattern test wasn't slow.** I chose a pattern without measuring it, and
   it finished in 3 seconds. I now use one that I timed first.
3. **Old results looked current.** During a slow search the page showed the previous
   count as if it were finished. Starting a search now marks the result as unfinished.

## Tests

`npm test` runs 38 Vitest tests:

- Parsing different timestamp and level styles, impossible dates, and words like
  "information" that contain a level.
- Lines split across chunks of 1, 2 and 7 bytes, CRLF line endings, and files with no
  final newline.
- Text search compared with a simple string search on generated logs, plus the level
  and time filters.
- Chart counts add up to the number of lines.
- Filters survive a trip through the URL.
- Scroll mapping at 1,000 and 1,000,000 rows.
- The regex time limit, with fake timers.

I also checked the build in Chrome at 375 px and 1440 px with a script. It opened a
file, loaded a million lines, stopped a slow pattern, used the keyboard to reach the
last line, and found no console errors. That script lives outside this repo.

**Measured** in Chrome on a 4-core Intel i5-6200U laptop with 8 GB of memory, while
other builds were running. Numbers from single runs:

| What | Time |
|---|---|
| Make and load 1,000,000 lines (79 MB) | 6.7 to 7.8 s, of which parsing 1.3 to 1.7 s |
| Level filter, 1,000,000 lines | 97 to 168 ms |
| Text search, 1,000,000 lines | 1.2 to 1.9 s. First matches after 38 to 520 ms |
| Regex `timeout\|exhausted`, 1,000,000 lines | 1.9 s |
| Longest page freeze in a session | 82 to 177 ms. I believe it is from startup, but I haven't confirmed that |

**Not tested:** Firefox, Safari, phones, screen readers, and files over 100 MB.

## Limits and what's next

- Ignoring case works for A to Z only. "É" won't find "é".
- Times without a time zone are treated as UTC.
- Regex matches aren't highlighted. That would mean running the pattern on the page,
  which is exactly what could freeze it.
- Files over 1 GB are refused, and everything must fit in the tab's memory.
- Next: faster text search, JSON log lines, and testing in other browsers.

## Licence

[MIT](LICENSE)
