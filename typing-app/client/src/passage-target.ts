export type PassageTarget = { kind: 'pair' | 'word'; text: string };

export function targetHint(target: PassageTarget) {
  const label = target.kind === 'word' ? `“${target.text}”` : target.text;
  return `Underlined: ${label}, the ${target.kind} you're practising.`;
}

export function targetPositions(passage: string, target: PassageTarget | null) {
  const positions = new Set<number>();
  if (!target?.text) return positions;
  const text = passage.toLowerCase();
  for (let start = text.indexOf(target.text); start !== -1; start = text.indexOf(target.text, start + 1)) {
    const end = start + target.text.length;
    if (target.kind === 'word' && (/\w/.test(text[start - 1] ?? '') || /\w/.test(text[end] ?? ''))) continue;
    for (let i = start; i < end; i++) positions.add(i);
  }
  return positions;
}

// Context shows the original passage. A committed error takes precedence over its target mark.
export function renderContext(line: HTMLElement, text: string, target: PassageTarget | null, response?: string) {
  const marked = targetPositions(text, target);
  const fragment = document.createDocumentFragment();
  let start = 0;
  let previous = '';
  for (let i = 0; i <= text.length; i++) {
    const style = response !== undefined && response[i] !== text[i] ? 'missed' : marked.has(i) ? 'practice-target' : '';
    if (style === previous && i < text.length) continue;
    if (i > start) {
      const run = text.slice(start, i);
      if (previous) {
        const span = document.createElement('span');
        span.className = previous;
        span.textContent = run;
        fragment.append(span);
      } else fragment.append(run);
    }
    start = i;
    previous = style;
  }
  line.replaceChildren(fragment);
}
