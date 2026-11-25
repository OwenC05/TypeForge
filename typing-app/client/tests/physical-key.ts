import type { TypingEngine } from '../src/engine.ts';

/** Send the physical position for a native text keystroke in an engine replay. */
export function qwertyKeydown(engine: TypingEngine, key: string, now: number) {
  engine.keydown({ key, code: key === ' ' ? 'Space' : 'Key' + key.toUpperCase() }, now);
}
