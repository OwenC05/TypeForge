import type { Edit } from './engine.ts';

export interface WordEvidenceV1 {
  /** Zero-based occurrence of a letter word in the prompt, including repetitions. */
  index: number;
  /** Graded on reaching full width or explicitly committing a short word.
   * A wrong press before that point counts even if it was corrected. */
  firstPass: 'correct' | 'missed' | 'unknown';
  /** Final attributable text; a full word can finish before the sentence timer. */
  outcome: 'correct' | 'incorrect' | 'unfinished' | 'unknown';
  /** An observed, attributable edit. Deleting correct text also counts. */
  edited: boolean;
  /** First to last press in a correct unedited word (2+ letters, intervals in (0, 5000] ms). */
  cleanMs?: number;
  /** Unique zero-based pair starts from contiguous first attempts; offsets may overlap. */
  pairAttempts: number[];
  pairMisses: number[];
  /** Subset of misses where both distinct letters were observed in reverse order. */
  swaps: number[];
  /** Attributable episodes opened by an end deletion in an incorrect prefix. */
  repairCount: number;
  /** All directly attributable deleted characters, including edits to correct text. */
  removedCharacters: number;
  /** Episodes which restored the pre-edit frontier with an observable positive duration. */
  timedRepairs: number;
  /** Sum of elapsed ms across timedRepairs, starting at the first corrective deletion. */
  recoveryMs: number;
}

export interface TypingEvidenceV1 {
  version: 1;
  /** Aggregated aligned first-attempt substitutions, including a witnessed reversal's second key. */
  confusions: { expected: string; actual: string; count: number }[];
  words: WordEvidenceV1[];
}

interface Word {
  index: number;
  start: number;
  text: string;
  trace?: Trace;
}

interface Trace {
  row: WordEvidenceV1;
  frontier: number; // Furthest offset reached, even if the user backspaces.
  freshStart: number; // Start of the current contiguous stretch of first presses.
  missed: boolean;
  firstPress?: number;
  lastPress?: number;
  repair?: { frontier: number; started?: number };
}

function startTrace(index: number): Trace {
  return {
    frontier: 0, freshStart: 0, missed: false,
    row: { index, firstPass: 'unknown', outcome: 'unfinished', edited: false,
      pairAttempts: [], pairMisses: [], swaps: [], repairCount: 0, removedCharacters: 0,
      timedRepairs: 0, recoveryMs: 0 },
  };
}

function pair(row: WordEvidenceV1, offset: number, missed: boolean, swap = false) {
  if (!row.pairAttempts.includes(offset)) row.pairAttempts.push(offset);
  if (missed && !row.pairMisses.includes(offset)) row.pairMisses.push(offset);
  if (swap && !row.swaps.includes(offset)) row.swaps.push(offset);
}

/** Only positions, counts and word clocks/frontiers are retained.
 * Actual letters are inspected in the engine's current response, never replayed
 * from a second text history. The prompt bounds every per-position collection.
 * A displaced separator, untrusted input, repeat or non-tail edit cuts off
 * positional attribution for the affected suffix until the next sentence.
 */
export class SentenceEvidenceCapture {
  private words: Word[];
  private at: Word[] = [];
  private prompt: string;
  private confusions = new Map<string, number>();
  private uncertainFrom = Infinity;

  private realText: boolean;

  constructor(prompt: string, realText = false) {
    this.prompt = prompt;
    this.realText = realText;
    this.words = Array.from(prompt.matchAll(realText ? /\S+/g : /[a-z]+/g), (match, index) => {
      const word = { index, start: match.index, text: match[0] };
      for (let p = word.start; p < word.start + word.text.length; p++) this.at[p] = word;
      return word;
    });
  }

  private confusion(expected: string, actual: string) {
    const key = expected + actual;
    this.confusions.set(key, (this.confusions.get(key) ?? 0) + 1);
  }

  private uncertain(position: number) {
    this.uncertainFrom = Math.min(this.uncertainFrom, position);
  }

  interrupt(position: number) {
    const word = this.at[position] ?? this.at[position - 1];
    const trace = word?.trace;
    if (!trace) return;
    trace.freshStart = trace.frontier;
    if (trace.repair) trace.repair.started = undefined;
    if (position < word.start + word.text.length) trace.firstPress = undefined;
  }

  edit(edit: Edit, response: string, now: number) {
    const { start, end, text } = edit;
    if (edit.tracked === false || edit.composing || edit.repeat || (edit.inputData != null && edit.inputData !== text) ||
      (text !== '' && !(this.realText ? /^[\x20-\x7e]$/ : /^[a-z ]$/).test(text))) {
      this.uncertain(start);
      return;
    }
    if (start === end && !text) return;
    if (this.uncertainFrom !== Infinity) {
      this.uncertain(start);
      return;
    }
    if (end !== response.length || (start < end && text)) {
      const word = this.at[start];
      if (word?.trace && (start === end || this.at[end - 1] === word)) {
        word.trace.row.edited = true;
        word.trace.row.removedCharacters += end - start;
      }
      this.uncertain(start);
      return;
    }
    const word = this.at[start];
    if (!text) {
      if (!word?.trace || this.at[end - 1] !== word) this.uncertain(start);
      else this.erase(word, word.trace, response, start, now);
      return;
    }

    const expected = this.prompt[start];
    if (!word || text === ' ') {
      if (text !== expected) {
        // A separator in the wrong position breaks the alignment of later words.
        const previous = this.at[start - 1];
        const aligned = word ? start - word.start === (word.trace?.frontier ?? 0) &&
          response.slice(word.start) === word.text.slice(0, start - word.start)
          : !previous || response.slice(previous.start) === previous.text;
        if (expected && aligned) {
          this.confusion(expected, text);
          if (word) word.trace ??= startTrace(word.index);
        }
        if (!word && previous?.trace && !previous.trace.row.edited) previous.trace.row.firstPass = 'unknown';
        this.uncertain(start);
      } else {
        const previous = this.at[start - 1];
        if (previous?.trace) this.closePairs(previous, previous.trace, response);
      }
      return;
    }

    const trace = word.trace ??= startTrace(word.index);
    const offset = start - word.start;
    const prefix = response.slice(word.start);
    const correctPrefix = word.text.startsWith(prefix);
    const fresh = offset === trace.frontier;
    if (text !== expected) trace.missed = true;
    if (fresh) {
      const contiguous = offset > trace.freshStart;
      const swapped = contiguous && !correctPrefix && prefix.slice(0, -1) === word.text.slice(0, offset - 1) &&
        prefix.at(-1) === expected && text === word.text[offset - 1];
      if (text !== expected) {
        if (correctPrefix || swapped) this.confusion(expected, text);
      }
      if (swapped) pair(trace.row, offset - 1, true, true);
      else if (contiguous && correctPrefix && text === expected) pair(trace.row, offset - 1, false);
      trace.frontier++;
    }

    const time = edit.pressTime;
    if (time === undefined || !Number.isFinite(time) || time < 0 || time > now ||
      (offset > 0 && (trace.lastPress === undefined || time <= trace.lastPress || time - trace.lastPress > 5000))) {
      trace.firstPress = undefined;
    } else if (offset === 0 && fresh) {
      trace.firstPress = time;
    }
    trace.lastPress = time;
    if (trace.repair && offset + 1 >= trace.repair.frontier && correctPrefix && text === expected) {
      if (trace.repair.started !== undefined && now > trace.repair.started) {
        trace.row.timedRepairs++;
        trace.row.recoveryMs += now - trace.repair.started;
      }
      trace.repair = undefined;
    }
    if (offset + 1 === word.text.length && trace.row.firstPass === 'unknown') {
      trace.row.firstPass = trace.missed ? 'missed' : 'correct';
    }
  }

  private erase(word: Word, trace: Trace, response: string, start: number, now: number) {
    const typed = response.slice(word.start);
    trace.row.edited = true;
    trace.row.removedCharacters += response.length - start;
    trace.firstPress = undefined;
    trace.freshStart = trace.frontier;
    if (!trace.repair && !word.text.startsWith(typed)) {
      trace.row.repairCount++;
      trace.repair = { frontier: typed.length, started: now };
    }
  }

  // A closed equal-width word with one substitution or one adjacent reversal
  // also establishes the neighbouring pairs. A shifted or compound mismatch
  // supplies only the unambiguous prefix and any directly seen reversal.
  private closePairs(word: Word, trace: Trace, response: string, row = trace.row) {
    const actual = response.slice(word.start, word.start + word.text.length);
    if (actual.length !== word.text.length) return;
    const mismatches: number[] = [];
    for (let i = 0; i < actual.length; i++) {
      if (actual[i] !== word.text[i]) mismatches.push(i);
    }
    if (mismatches.length > 1 && !(mismatches.length === 2 && mismatches[1] === mismatches[0] + 1 &&
      row.swaps.includes(mismatches[0]))) return;
    for (let i = trace.freshStart; i < actual.length - 1; i++) {
      pair(row, i, actual[i] !== word.text[i] || actual[i + 1] !== word.text[i + 1]);
    }
  }

  summary(response: string, submitted: boolean): TypingEvidenceV1 | undefined {
    const words: WordEvidenceV1[] = [];
    for (const word of this.words) {
      const trace = word.trace;
      if (!trace) continue;
      const row = structuredClone(trace.row);
      const end = word.start + word.text.length;
      if (end >= this.uncertainFrom) row.outcome = 'unknown';
      else if (response.length >= end || (submitted && response.length > word.start)) {
        row.outcome = response.slice(word.start, end) === word.text ? 'correct' : 'incorrect';
        if (row.firstPass === 'unknown') row.firstPass = 'missed';
        this.closePairs(word, trace, response, row);
        if (row.firstPass === 'correct' && row.outcome === 'correct' && !row.edited &&
          word.text.length >= 2 && trace.firstPress !== undefined && trace.lastPress !== undefined) {
          row.cleanMs = trace.lastPress - trace.firstPress;
        }
      }
      row.pairAttempts.sort((a, b) => a - b);
      row.pairMisses.sort((a, b) => a - b);
      words.push(row);
    }
    if (!words.length && !this.confusions.size) return undefined;
    const confusions = Array.from(this.confusions, ([key, count]) => ({ expected: key[0], actual: key[1], count }));
    return { version: 1, confusions, words };
  }
}
