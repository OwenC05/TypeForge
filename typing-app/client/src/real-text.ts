import bank from './generated/real-text-v1.json' with { type: 'json' };
import { shufflePrompts, type Prompt } from './corpus.ts';
import { REAL_PASSAGE_LIMIT, type SessionResult } from './engine.ts';

export type TextKind = NonNullable<SessionResult['settings']['text']>;
export const CUSTOM_TEXT_LIMIT = 20_000;
export const CUSTOM_TEXT_KEY = 'typeforge-custom-text-v1';

export const realAssessmentPrompts: readonly Prompt[] = bank.assessment;

export function selectRealPrompts(mode: 'practice' | 'assessment', excludeIds: readonly string[] = [], random = Math.random) {
  const excluded = new Set(excludeIds);
  return shufflePrompts(bank[mode].filter(prompt => !excluded.has(prompt.id)), random);
}

const latin: Record<string, string> = {
  Æ: 'AE', æ: 'ae', Œ: 'OE', œ: 'oe', Ø: 'O', ø: 'o', Ł: 'L', ł: 'l', Ð: 'D', ð: 'd',
  Đ: 'D', đ: 'd', Þ: 'Th', þ: 'th', ß: 'ss', ẞ: 'SS', ı: 'i', Ħ: 'H', ħ: 'h', Ŋ: 'N', ŋ: 'n',
};

export function normaliseText(raw: string) {
  let output = '', quotes = 0, dashes = 0, ellipses = 0, letters = 0, removed = 0;
  for (const ch of raw.normalize('NFC')) {
    if (/^[\x20-\x7e]$/.test(ch)) output += ch;
    else if (/[‘’‚‛“”„‟]/.test(ch)) {
      output += '‘’‚‛'.includes(ch) ? "'" : '"';
      quotes++;
    } else if (ch === '–' || ch === '—') { output += '-'; dashes++; }
    else if (ch === '…') { output += '...'; ellipses++; }
    else if (/[\p{Z}\t\n\r\v\f\u0085]/u.test(ch)) output += ' ';
    else if (/\p{Script=Latin}/u.test(ch)) {
      const base = ch.normalize('NFKD').replace(/\p{M}/gu, '');
      const ascii = latin[base] ?? base;
      if (/^[A-Za-z]+$/.test(ascii)) { output += ascii; letters++; }
      else removed++;
    } else removed++;
  }
  output = output.replace(/ +/g, ' ').trim();
  const truncated = output.length > CUSTOM_TEXT_LIMIT;
  return { text: output.slice(0, CUSTOM_TEXT_LIMIT).trimEnd(), quotes, dashes, ellipses, letters, removed, truncated };
}

export function splitPassages(text: string): string[] {
  const passages: string[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + REAL_PASSAGE_LIMIT, text.length);
    if (end < text.length) {
      const space = text.slice(start, end + 1).lastIndexOf(' ');
      if (space > 0) end = start + space;
      const candidate = text.slice(start, end);
      // Prefer the last complete sentence that fits, including a closing quote or bracket.
      for (const match of candidate.matchAll(/[.!?]+["')\]]*(?= |$)/g)) {
        const boundary = start + match.index + match[0].length;
        if (text[boundary] === ' ') end = boundary;
      }
    }
    passages.push(text.slice(start, end));
    start = end + Number(text[end] === ' ');
  }
  return passages;
}

export interface SavedText { text: string; position: number }
type TextStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
function browserStore(): TextStore | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

export function readCustomText(store = browserStore()): SavedText | null {
  try {
    const value = JSON.parse(store?.getItem(CUSTOM_TEXT_KEY) ?? 'null');
    if (value?.version !== 1 || typeof value.text !== 'string' || !value.text.length ||
        value.text.length > CUSTOM_TEXT_LIMIT || !/^[!-~]+(?: [!-~]+)*$/.test(value.text) ||
        !Number.isSafeInteger(value.position) || value.position < 0) return null;
    return { text: value.text, position: value.position };
  } catch { return null; }
}

export function writeCustomText(value: SavedText | null, store = browserStore()): boolean {
  try {
    if (!store) return false;
    if (value) store.setItem(CUSTOM_TEXT_KEY, JSON.stringify({ version: 1, ...value }));
    else store.removeItem(CUSTOM_TEXT_KEY);
    return true;
  } catch { return false; }
}

export function customPrompts(saved: SavedText) {
  const passages = splitPassages(saved.text);
  const offset = saved.position % passages.length;
  return passages.map((_, index) => {
    const i = (index + offset) % passages.length;
    return { id: `custom-${i}`, text: passages[i]! };
  });
}

/** The unfinished prompt and abandoned blocks never consume a passage. */
export function advanceCustomText(start: SavedText, submitted: number, store = browserStore()): SavedText | null {
  const latest = readCustomText(store);
  if (!latest || latest.text !== start.text || !submitted) return latest;
  // Concurrent tabs can finish an overlapping range; never skip unread passages or rewind the bookmark.
  const next = { text: latest.text, position: Math.max(latest.position, start.position + submitted) };
  return writeCustomText(next, store) ? next : latest;
}
