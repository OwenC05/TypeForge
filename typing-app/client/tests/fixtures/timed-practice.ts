import assert from 'node:assert/strict';
import { practicePrompts } from '../../src/corpus.ts';
import { qwertyKeydown } from '../physical-key.ts';
import { TypingEngine } from '../../src/engine.ts';
import { validateResult } from '../../src/storage.ts';

export function timedPractice(promptNumbers: readonly string[], unfinishedLast = false) {
  const prompts = promptNumbers.map(number => {
    const prompt = practicePrompts.find(p => p.id === `practice-${number}`);
    assert.ok(prompt, `Missing practice prompt ${number}`);
    return prompt;
  });
  const engine = new TypingEngine({ id: crypto.randomUUID(), prompts, mode: 'practice',
    durationMs: 30000, inputMode: 'flow-v1', corpusVersion: '1' });
  let time = 0;
  for (const [index, prompt] of prompts.entries()) {
    const text = unfinishedLast && index === prompts.length - 1 ? prompt.text[0]! : prompt.text + ' ';
    for (const char of text) {
      const start = engine.value.length;
      time += 40;
      qwertyKeydown(engine, char, time);
      assert.ok(engine.edit({ start, end: start, text: char, pressTime: time }, time));
    }
  }
  engine.tick(time + 30000);
  const result = engine.result('2026-11-20T12:00:00.000Z');
  assert.ok(result);
  validateResult(result);
  return result;
}
