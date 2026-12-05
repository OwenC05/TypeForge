import type { EngineSnapshot } from './engine.ts';

export type PendingEdit = { value: string; start: number; end: number; type: string; data: string | null };
export type PhysicalKey = { key: string; time: number; repeat: boolean; start: number; end: number };

// Native selection ranges disambiguate repeated letters and replacing equal text.
export function reconstructEdit(before: PendingEdit, value: string) {
  const { value: old, start, end, type, data } = before;
  if (type.startsWith('insert') && data !== null && old.slice(0, start) + data + old.slice(end) === value) {
    return { start, end, text: data, tracked: type === 'insertText' && data.length === 1 };
  }
  if (type.startsWith('delete')) {
    let from = start;
    let to = end;
    if (start === end) {
      const count = old.length - value.length;
      if (type.endsWith('Backward')) from -= count;
      else if (type.endsWith('Forward')) to += count;
    }
    if (from >= 0 && to >= from && old.slice(0, from) + old.slice(to) === value) {
      return { start: from, end: to, text: '', tracked: true };
    }
  }
  let from = 0;
  while (from < old.length && from < value.length && old[from] === value[from]) from++;
  let tail = 0;
  while (tail < old.length - from && tail < value.length - from && old[old.length - 1 - tail] === value[value.length - 1 - tail]) tail++;
  return { start: from, end: old.length - tail, text: value.slice(from, value.length - tail), tracked: false,
    inputData: type.startsWith('insert') ? data : null };
}

export const typingSurface = `    <label class="sr-only" for="typing-input">Type the passage</label>
    <p id="target-description" class="sr-only"></p>
    <p id="typing-help" class="sr-only"><span id="edit-help"></span><span id="practice-target-help"></span></p>
    <div class="surface-wrap">
      <div class="stage-cover"><button class="key key-primary" id="continue-typing" type="button">start typing ↵</button></div>
      <div class="typing-surface" id="typing-viewport">
        <p id="previous-prompt" class="passage-context" aria-hidden="true"></p>
        <div class="active-passage"><div class="prompt" id="prompt" aria-hidden="true"></div>
          <textarea class="typing-input" id="typing-input" rows="1" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="target-description typing-help"></textarea>
        </div><p id="next-prompt" class="passage-context" aria-hidden="true"></p>
      </div>
    </div>`;

export function drawPassage(prompt: HTMLElement, viewport: HTMLElement, input: HTMLTextAreaElement,
  snapshot: EngineSnapshot, start: number, end: number, caret: number, markedLetters: ReadonlySet<number>) {
  prompt.replaceChildren();
  // Mirror the actual response, not target offsets: extra letters and native
  // selections must wrap at exactly the same positions as the textarea.
  const displayed = snapshot.value + snapshot.prompt.text.slice(snapshot.value.length);
  let mismatch: HTMLElement | null = null;
  let expected = '';
  for (let index = 0; index <= displayed.length; index++) {
    const span = document.createElement('span');
    span.textContent = displayed[index] ?? '​';
    const wrong = index < snapshot.value.length && snapshot.value[index] !== snapshot.prompt.text[index];
    span.className = [index < snapshot.value.length ? (wrong ? 'wrong' : 'correct') : '',
      markedLetters.has(index) && !wrong ? 'practice-target' : '',
      index >= start && index < end ? 'selected' : '', index === caret ? 'cursor' : ''].filter(Boolean).join(' ');
    // A Space typed over a letter would draw a blank. The space stays (it is a wrap point in the
    // textarea too) and CSS draws the replaced letter over it, out of flow.
    const replaced = snapshot.prompt.text[index];
    if (wrong && displayed[index] === ' ' && replaced && replaced !== ' ') { span.classList.add('typed-space'); span.dataset.letter = replaced; }
    if (wrong && !mismatch) {
      // Lowest positional mismatch only; no edit-distance alignment is inferred.
      mismatch = span;
      expected = index >= snapshot.prompt.text.length ? 'extra' : snapshot.prompt.text[index] === ' ' ? '␣' : snapshot.prompt.text[index]!;
      span.classList.add('first-mismatch');
      span.dataset.expected = expected;
    }
    prompt.append(span);
  }
  const marker = prompt.querySelector<HTMLElement>('.cursor');
  if (marker) {
    // One read batch inside the existing forced layout: caret, viewport and mismatch
    // rectangles are read before any write, so the cue adds no extra layout pass.
    const markerRect = marker.getBoundingClientRect();
    const viewRect = viewport.getBoundingClientRect();
    const mismatchRect = mismatch?.getBoundingClientRect();
    const scrolled = viewport.scrollTop;
    const viewHeight = viewport.clientHeight;
    const top = markerRect.top - viewRect.top + scrolled;
    const nextScroll = Math.max(0, top - viewHeight / 2);
    viewport.scrollTop = nextScroll;
    if (mismatch && mismatchRect && mismatch !== marker) {
      const mismatchTop = mismatchRect.top - viewRect.top + scrolled;
      const sameLine = Math.abs(mismatchRect.top - markerRect.top) < markerRect.height / 2;
      const visible = mismatchTop >= nextScroll && mismatchTop + mismatchRect.height <= nextScroll + viewHeight;
      if (!sameLine || !visible) {
        marker.dataset.pointer = `↶ earlier error · expected ${expected}`;
        marker.classList.add(markerRect.left - viewRect.left > viewRect.width / 2 ? 'pointer-left' : 'pointer-right');
      }
    }
  }
  input.scrollTop = 0;
}
