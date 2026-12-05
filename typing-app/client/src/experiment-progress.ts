import { experimentHref, progressLine, readExperiment } from './experiment-context.ts';
import { subscribeStorageInvalidation } from './storage.ts';

export function mountExperimentProgress(host: HTMLElement) {
  let version = 0;
  async function refresh() {
    const revision = ++version;
    try {
      const { state } = await readExperiment();
      if (version !== revision || !host.isConnected) return;
      const current = state.kind === 'result' && state.cancelled && !state.pooled.k ? state.next : state;
      const copy = progressLine(current);
      if (!copy) { host.replaceChildren(); return; }
      host.innerHTML = `<section class="insight" aria-labelledby="experiment-card-title"><h2 class="insight-label" id="experiment-card-title">Experiment</h2>
        <div class="insight-body"><p></p><a class="go" href="${experimentHref}">${current.kind === 'ready-to-start' ? 'See how it works' : 'View experiment'} →</a></div></section>`;
      host.querySelector('p')!.textContent = copy;
    } catch { /* Optional history. Ordinary Progress is already usable. */ }
  }
  const unsubscribe = subscribeStorageInvalidation(refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
  window.addEventListener('pagehide', unsubscribe, { once:true });
  void refresh();
}
