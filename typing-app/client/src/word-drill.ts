export interface WordDrill { word: string; passageCount: number }

export const MAX_WORD_PASSAGES = 16;

export function isPracticeWord(word: unknown): word is string {
  return typeof word === 'string' && /^[a-z]{1,32}$/.test(word);
}

export function isWordDrill(value: unknown): value is WordDrill {
  if (!value || typeof value !== 'object' || !('word' in value) || !('passageCount' in value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return (prototype === Object.prototype || prototype === null) && Object.keys(value).length === 2 && isPracticeWord(value.word) &&
    typeof value.passageCount === 'number' && Number.isInteger(value.passageCount) &&
    value.passageCount >= 1 && value.passageCount <= MAX_WORD_PASSAGES;
}

export function wordDrillLabel({ word, passageCount }: WordDrill) {
  return passageCount === 1 ? `Word practice · ${word} · repeated passage` : `Word practice · ${word}`;
}
