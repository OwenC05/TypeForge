/** A small inline line chart with labelled value gridlines. Drawn at the host's own width so the
 * axis text keeps its size on narrow screens; observed points only, no smoothing or fitted trend. */
export interface ChartPoint { x: number; y: number }
export interface ChartOptions {
  /** Accessible summary; a visible text summary should also follow the chart. */
  label: string;
  unit: string;
  height?: number;
  /** Labels under the first and last x positions. */
  xLabels?: [string, string];
  /** Draw a dot on every point (sessions) rather than a plain line (time samples). */
  dots?: boolean;
  /** Include zero in the value range. */
  zero?: boolean;
}

function niceStep(span: number, count: number) {
  const raw = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map(m => m * magnitude).find(step => step >= raw)!;
}

export function scale(values: readonly number[], zero = false, count = 3) {
  let min = Math.min(...values), max = Math.max(...values);
  if (zero) min = Math.min(0, min);
  if (max - min < 1e-9) { min -= 5; max += 5; }
  const step = niceStep(max - min, count);
  const low = Math.floor(min / step) * step, high = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = low; value <= high + step / 2; value += step) ticks.push(Number(value.toFixed(6)));
  return { low, high, ticks };
}

const format = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 1 });

function render(host: HTMLElement, points: readonly ChartPoint[], options: ChartOptions) {
  const width = Math.max(240, Math.round(host.clientWidth || 640));
  const height = options.height ?? 180;
  const left = 58, right = 10, top = 10, bottom = options.xLabels ? 26 : 10;
  const { low, high, ticks } = scale(points.map(p => p.y), options.zero);
  const xs = points.map(p => p.x);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const px = (x: number) => left + (maxX === minX ? (width - left - right) / 2 : (x - minX) / (maxX - minX) * (width - left - right));
  const py = (y: number) => top + (1 - (y - low) / (high - low)) * (height - top - bottom);
  // The unit rides on the highest value label, so it never collides with a tick.
  const grid = ticks.map((tick, i) => `<line class="grid" x1="${left}" x2="${width - right}" y1="${py(tick)}" y2="${py(tick)}"/>`
    + `<text class="axis-label" x="${left - 8}" y="${py(tick) + 4}" text-anchor="end">${format(tick)}${i === ticks.length - 1 ? ` ${options.unit}` : ''}</text>`).join('');
  const path = points.length > 1 ? `<polyline class="series" points="${points.map(p => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`).join(' ')}"/>` : '';
  const dots = options.dots || points.length === 1 ? points.map((p, i) =>
    `<circle class="dot${i === points.length - 1 ? ' is-latest' : ''}" cx="${px(p.x).toFixed(1)}" cy="${py(p.y).toFixed(1)}" r="3.5"/>`).join('') : '';
  const labels = options.xLabels ? `<text class="axis-label" x="${left}" y="${height - 6}">${options.xLabels[0]}</text>`
    + `<text class="axis-label" x="${width - right}" y="${height - 6}" text-anchor="end">${options.xLabels[1]}</text>` : '';
  host.innerHTML = `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${options.label.replace(/"/g, '&quot;')}">${grid}${path}${dots}${labels}</svg>`;
}

const observed = new WeakMap<HTMLElement, ResizeObserver>();
export function drawLineChart(host: HTMLElement, points: readonly ChartPoint[], options: ChartOptions) {
  observed.get(host)?.disconnect();
  observed.delete(host);
  if (!points.length) { host.replaceChildren(); return; }
  render(host, points, options);
  if (typeof ResizeObserver === 'undefined') return;
  let width = host.clientWidth;
  const watcher = new ResizeObserver(() => {
    if (!host.isConnected) { watcher.disconnect(); return; }
    if (host.clientWidth === width) return;
    requestAnimationFrame(() => {
      if (!host.isConnected || observed.get(host) !== watcher || host.clientWidth === width) return;
      width = host.clientWidth;
      render(host, points, options);
    });
  });
  watcher.observe(host);
  observed.set(host, watcher);
}
