# TypeForge product guide

## Start a block

The home page opens General practice with the passage focused. The first accepted character starts the clock. Choose 15, 30, 60 or 120 seconds. The first visit uses 30 seconds for practice and 60 for assessment. The browser remembers the duration and text choice for each mode, plus the chosen practice kind and manual pair. A saved result, including an older one, ends the first-visit welcome.

Space after the last word submits the passage. Backspace edits the current passage. Enter explains how to advance. Tab restarts the block with fresh passages and discards an unfinished attempt. Shift+Tab, or Escape then Tab, leaves the passage. Leaving the field during a run flags it and the timer continues. WPM includes correctly positioned characters in the final partial passage. Accuracy includes mistakes later corrected.

## Choose the text

| Choice | What the typist gets |
| --- | --- |
| General | 80 everyday lowercase sentences. Clean, submitted passages can teach Suggested. |
| Assessment | A separate bank of 600 lowercase sentences. A fresh retest excludes the originating assessment’s prompts, including the final partial passage. An unavailable or incompatible origin gets an explanation and a new assessment. |
| Pair and issued Suggested | A scored word warm-up, then shuffled whole sentences with the pair underlined. Each of the 100 picker pairs has 40 sentences. The warm-up appears once per block and its saved ID identifies the drill bank and words. |
| Word | A result or recurring mistake can open up to 16 distinct practice passages containing the whole word. A single matching passage is labelled as repeated. An unavailable exercise links to General. |
| Real text | An optional key in General and Assessment switches on exact capitals, punctuation, digits and symbols. Each mode has its own 300-passage bank. Targeted drills use their own text. |

With real text on, **Why?** offers **use your own text**. The dialog previews the passage count and any changes needed to make pasted characters typeable. It keeps up to 20,000 normalised characters and divides them into passages of up to 49 characters. Saved text resumes from the number of completed passages, including across practice and assessment. Changing the text resets its bookmark. Real text and personal text are scored as displayed and saved with their kind. They supply neither coach timings nor Ridge comparisons. [Sentence sources](../typing-app/client/src/generated/CORPUS-ATTRIBUTION.md)

## How Suggested chooses a pair

**The coach uses clean evidence only.** It reads up to 200 clean, submitted standard passages from saved General practice and assessments on a physical QWERTY keyboard. TypeForge detects the layout from physical letter-key positions. A mistake or edit excludes that passage. Flagged runs, focused drills, experiment checks and incompatible historical timing records stay outside this evidence. [Eligibility decision](../ml/analysis/corrections-v3-report.md)

L5 estimates a usual time for each pair at the typist’s speed and a personal gap from that expectation. A candidate needs at least two timings and greater than 95% model confidence that it takes over 10% longer than expected. Among qualifying pairs, Suggested chooses the largest estimated time cost in ordinary text. Current experiment pairs are set aside. Below a rounded ratio of 1.5 the app gives a percentage, such as “about 40% longer”. From 1.5 it gives a multiple, such as “about 2.2× as long”. At or below parity it says “no longer”.

| Suggested state | What happens |
| --- | --- |
| Empty | General runs while the coach waits for eligible typing. Why explains the keyboard requirement when the last ordinary run used an unsupported layout. |
| Watching | A pair with two or more timings has an estimated gap of at least 10% but has yet to qualify. The typist can continue General. A reserved pair can also leave Suggested watching other pairs. |
| Building | With fewer than 100 clean passages and no standout pair, General continues. |
| Settled | From 100 clean passages with no standout pair, Suggested recommends General. It displays the full evidence window as **200+**. |
| Ready | The Suggested key names the pair. The ready hint explains the underline. Why gives the coach estimate, timing count and Lab link. When a current journey has enough later timings, Why adds its state and evidence count and links to that journey. |
| Paused | Recent timings fit the model poorly. Why gives the coverage and threshold, and General remains available. |

The fit check compares the mean timing for each observed pair in a sentence with an 80% range predicted from earlier sentences. It uses the latest 20 checked sentences. After eight checked sentences, coverage below 70% pauses selection. The model learned from full-size and laptop QWERTY keyboards at about 32–150 WPM. Beyond those speeds the app labels its expectations as extrapolated. [Model evidence](../ml/README.md#l5-practice-coach)

## Read a result

General and Assessment lead with WPM and accuracy. A Pair or issued Suggested result leads with the practised letters. The first row gives the geometric mean of clean intervals in this drill and its count. The next rows show the typist’s measured time in earlier ordinary typing and the L5 estimate for someone at their speed. The comparison reads history strictly before this result, ordered by completion time and ID. Missing timings, unavailable history and extrapolation are labelled. A link opens the pair on Progress.

A word result leads with first tries, repairs and unfinished or missed words, and compares with the latest earlier block for that word when available. Partial tracking is identified. **What stood out** can show up to three findings, prioritising qualifying words, observed reversals, a key with at least three misses in ten or more first tries, then other repaired or incorrect words. Sparse key observations remain in the inspector. A clean run reports its first-try count.

**Inspect keys and words** opens the keyboard, substitutions, words, pairs, timings and run counts. A word qualifies for direct practice after two repaired occurrences or two first-pass misses. A pair qualifies after misses in two different words, with at least two attempts in each. **Again** starts the next block at the same settings. Reopened results retain the target and passage evidence. Assessment model checks compare predictions frozen before the sentence with the eligible observations that followed.

## Follow ordinary typing in Progress

Progress opens with activity for today and the last seven days, then **Pairs**. A pair journey starts when the first Suggested block for that pair is completed. Matching manual and Suggested blocks count as practice. Later **ordinary typing** means clean eligible passages from General and assessments, including typing in the same sitting. A drill’s own timings cannot demonstrate improvement.

The hollow start marker is Suggested’s estimate reconstructed from up to 200 eligible passages before selection. It requires two starting timings. Later readings use the measured average log interval relative to the expected time at the typist’s observed speed, within the latest 200 eligible passages after the start. Each plotted local day needs two timings. With fewer than 20 later timings the card says how many are available and draws separate points. At 20, the points are connected. The values table distinguishes the estimate from dated observations.

**Improving** requires a drop of at least a factor of 1.10 in the time ratio and more than two standard errors of separation, both with all recent evidence and after removing the newest whole sentences containing at least ten pair timings. A weaker exit check prevents a single noisy block from overturning that state. **Caught up** requires at least 40 later timings, a measured time at most 1.10× the expected time, and a cleared coach flag on both windows. Graduation freezes at the qualifying result. A later reissue starts a new journey. The likely range describes ordinary variation. A journey cannot tell whether practice caused the change.

Speed shows General WPM by block length and a separate assessment trend. Real-text General has its own duration selector when present. Personal text and real-text assessments appear in Sessions. Mistakes previews five rows and opens the remaining counts on request. It considers up to 20 recent sessions and distinguishes ordinary from targeted practice. A pair link opens its journey when available, otherwise its measured timing lookup.

## Test whether practice helped

The optional **practice experiment** in Progress is the tool for a causal question. It matches two unused, confidently slow pairs with similar gaps, no shared letter, a Pair drill and two fresh measurement forms. The current bank covers **25 pairs**, each with at least 30 target occurrences per form before previously typed text is removed.

The typist opts in, takes a fresh first check, then reveals the fair coin that assigns one pair to practice and holds the other back. Two 30-second blocks make a practice day. Five days fit within eight local calendar days. A second check measures both pairs on different fresh sentences. Each check aims for 20 clean timings per pair and can be paused. Sessions labels the before and after checks separately. A due notice appears outside the practice settings when there is a block or second check to do.

One round is a hint. The result compares change in the practised pair with change in the held-back pair and shows a likely range. The pooled verdict needs at least **six completed rounds** and can still be unclear. The screen records missed practice, late checks, direct practice of the held-back pair and incidental timings during the assigned drill. Cancellation and deletion are available under **Your experiment data**. [Schedule, results and data handling](pilot/experiment-v1.md)

## Inspect the Lab

**Your typing** gives clean passages read, estimated letter-pair speed, recent fit and up to three pair gaps of at least 10%. **The coach (L5)** reports the held-out comparison with the typist’s own earlier average, its uncertainty and coverage by speed band. This evaluates timing prediction. The collapsed **Assessment model check (Ridge)** contains the separate assessment benchmark. The Lab also explains how data were split by typist and how the shipped model runs locally.

## Storage and local use

Completed results live in IndexedDB in the current browser profile and site address. Preferences and pasted text use localStorage. Results can be reopened, exported or deleted. A failed save leaves the result available for retry or export while the page is open, and practice can continue. An invalid save offers export. Clearing site data removes local history. A safety stop offers a partial diagnostic.

Use Node.js 24 or newer in `typing-app/client`. Run `npm ci`, then `npm run dev`. The production build writes to `dist` and uses relative links. [Local commands](../README.md#run-locally) · [Verification](verification.md)
