# Build log

Real problems, in the order they happened. Timings are from Chrome on a 4-core
i5-6200U laptop with 8 GB of memory. Other builds were running at the same time.

## 1. Loading a million lines took 30 to 40 seconds

- **Symptom:** 50,000 lines loaded in about 0.7 s, but a million took 41.8 s. That is
  far worse than 20 times longer.
- **Wrong turns:** I first made the generator faster, which halved its time in Node
  but barely changed the browser. Then I made the worker pause less often. No change.
- **Measuring:** I added a separate timer for parsing. Parsing was 25.2 s of 30.8 s.
  A benchmark showed `Uint8Array.indexOf` itself was fast. The store took 1.1 s for
  200,000 lines but 23 s for a million, so the cost grew faster than the line count.
- **Cause:** the store keeps one large buffer, made big enough for the whole file in
  advance. After the last newline in each chunk, `indexOf(10, from)` kept searching
  through the empty rest of that buffer, up to 90 MB, for every chunk.
- **Fix:** search only `bytes.subarray(0, size)`. A million lines now load in 6.7 to
  7.8 s, and parsing takes 1.3 to 1.7 s of that. The parsing time is now shown in the app.

## 2. My test for a slow pattern wasn't slow

- **Symptom:** my browser check typed `^(\w+\s?)*$`, expecting the worker to be stopped.
  It finished in about 3 seconds instead.
- **Cause:** I had picked the pattern without measuring it on these lines.
- **Fix:** I timed several in Node on one real line. `^(.*)*!$` took 738 ms on just
  24 characters, so on a full line it effectively never ends. With that pattern the app
  stops the regex worker after 2 seconds and shows a message, at 375 px and 1440 px.

## 3. The status showed old results while a new filter ran

- **Symptom:** after typing the slow pattern, the page still said "39,963 of
  1,000,000 lines match", the count from the previous search, for two seconds.
- **Cause:** the result was only replaced when the first batch of the new filter
  arrived, and a slow pattern sends no batch.
- **Fix:** sending a filter now marks the result as unfinished at once. The old rows
  stay on screen, but the status says the search is still running.

## 4. The browser check read results too early

- **Symptom:** checks reported counts that belonged to the previous filter.
- **Cause:** my script waited for the status to say "lines match", which was already
  true before the new filter started.
- **Fix:** the script waits briefly first. Problem 3 had the same root: "finished"
  wasn't reset when a new search began.
