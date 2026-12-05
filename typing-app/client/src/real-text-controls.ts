import { CUSTOM_TEXT_LIMIT, normaliseText, splitPassages, type SavedText, type TextKind, writeCustomText } from './real-text.ts';

export const realTextWhy = `<div id="real-text-why">
  <p>Real text has capitals, punctuation and numbers, like everyday writing. Its runs have their own speed history and don't change Suggested.</p>
  <p id="real-text-prediction" hidden>Predictions aren't made for real text.</p>
  <div class="real-text-actions" hidden><button type="button" class="text-button" id="edit-real-text">use your own text…</button>
    <button type="button" class="text-button" id="use-bank" hidden>use TypeForge's real text</button></div>
</div>`;

const number = new Intl.NumberFormat('en-GB');
const quantity = (n: number, one: string, many = one + 's') => `${number.format(n)} ${n === 1 ? one : many}`;

export function normalisationSummary(result: ReturnType<typeof normaliseText>) {
  const changes = [
    result.quotes && quantity(result.quotes, 'curly quote'),
    result.dashes && quantity(result.dashes, 'dash', 'dashes'),
    result.ellipses && quantity(result.ellipses, 'ellipsis', 'ellipses'),
    result.letters && quantity(result.letters, 'accented letter'),
  ].filter((value): value is string => typeof value === 'string');
  return [
    changes.length && `Changed ${new Intl.ListFormat('en-GB').format(changes)} to keyboard characters.`,
    result.removed && `Removed ${quantity(result.removed, 'character')} that ${result.removed === 1 ? "isn't" : "aren't"} on a keyboard.`,
    result.truncated && `Kept the first ${number.format(CUSTOM_TEXT_LIMIT)} characters.`,
  ].filter(Boolean).join(' ');
}

export function mountRealTextControls(assessment: boolean, getSaved: () => SavedText | null, select: (custom: boolean) => void) {
  const why = document.querySelector<HTMLElement>('#real-text-why')!;
  const edit = why.querySelector<HTMLButtonElement>('#edit-real-text')!;
  const bank = why.querySelector<HTMLButtonElement>('#use-bank')!;
  const dialog = document.createElement('dialog');
  dialog.className = 'custom-text-dialog';
  dialog.setAttribute('aria-labelledby', 'custom-title');
  dialog.setAttribute('aria-describedby', 'custom-instructions');
  dialog.innerHTML = `<form method="dialog">
    <h2 id="custom-title">Type your own text</h2>
    <p id="custom-instructions">Paste anything you want to practise: an email, notes, a chapter.</p>
    <label for="custom-input">Text to practise</label>
    <textarea id="custom-input" rows="6" autofocus spellcheck="false"></textarea>
    <div role="status" aria-live="polite" aria-atomic="true" class="custom-summary">
      <p class="custom-count"></p><p class="custom-changes"></p></div>
    <div class="custom-buttons"><button type="button" class="key key-primary" id="apply-custom">use this text</button>
      <button type="submit" class="key">cancel</button>
      <button type="button" class="text-button" id="remove-custom">remove saved text</button></div>
  </form>`;
  document.body.append(dialog);
  const input = dialog.querySelector('textarea')!;
  const apply = dialog.querySelector<HTMLButtonElement>('#apply-custom')!;
  const remove = dialog.querySelector<HTMLButtonElement>('#remove-custom')!;
  const changes = dialog.querySelector<HTMLElement>('.custom-changes')!;
  let normalised = normaliseText('');
  function describe() {
    normalised = normaliseText(input.value);
    dialog.querySelector('.custom-count')!.textContent = `${quantity(normalised.text.length, 'character')} · ${quantity(splitPassages(normalised.text).length, 'passage')}`;
    changes.textContent = normalisationSummary(normalised);
    apply.disabled = !normalised.text;
  }
  edit.onclick = () => {
    const saved = getSaved();
    input.value = saved?.text ?? '';
    remove.hidden = !saved;
    describe();
    dialog.showModal();
    input.focus();
  };
  input.oninput = describe;
  function commit(value: SavedText | null) {
    if (!writeCustomText(value)) {
      changes.textContent = 'Browser storage is unavailable. Your text is still here to copy or try again.';
      return;
    }
    dialog.close();
    select(Boolean(value));
    edit.focus();
  }
  apply.onclick = () => {
    const saved = getSaved();
    if (normalised.text) commit({ text: normalised.text, position: saved?.text === normalised.text ? saved.position : 0 });
  };
  remove.onclick = () => commit(null);
  bank.onclick = () => { select(false); edit.focus(); };
  return (kind: TextKind | undefined, available: boolean) => {
    const toggle = document.querySelector<HTMLButtonElement>('#real-text')!;
    toggle.textContent = kind === 'custom' ? 'your text' : 'real text';
    toggle.setAttribute('aria-pressed', String(Boolean(kind)));
    toggle.disabled = !available;
    toggle.setAttribute('aria-disabled', String(!available));
    toggle.title = available ? '' : 'Real text is for General practice and assessments.';
    // The explanation belongs with the key: Pair and Suggested can't use real text.
    why.hidden = !available;
    why.querySelector<HTMLElement>('.real-text-actions')!.hidden = !kind;
    why.querySelector<HTMLElement>('#real-text-prediction')!.hidden = !assessment || !kind;
    edit.textContent = kind === 'custom' ? 'edit your text…' : 'use your own text…';
    bank.hidden = kind !== 'custom';
  };
}
