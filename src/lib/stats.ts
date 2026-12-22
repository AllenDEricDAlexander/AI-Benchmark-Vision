import type { Benchmark, DocumentRow } from './types';
export type Window = { from: string; to: string };
export type Span = 'quarter' | 'half' | 'year';
export type Stat = {
  b: Benchmark;
  n: number;
  rate: number | null;
  rank: number | null;
  previous: number | null;
  oldRank: number | null;
  delta: number | null;
  series: (number | null)[];
  ranks: (number | null)[];
};
export const baseline = { from: '2024-01-01', to: '2025-12-31' };
export const full = { from: '2024-01-01', to: '2026-11-09' };
export const periodLabel = (p: Window) => p.from.replaceAll('-', '.') + ' – ' + p.to.replaceAll('-', '.');
export const inPeriod = (rows: DocumentRow[], p: Window) =>
  rows.filter((r) => r.published >= p.from && r.published <= p.to);
export function frequencies(rows: DocumentRow[]) {
  const map: Record<string, number> = Object.create(null);
  for (const r of rows) for (const id of new Set(r.items)) map[id] = (map[id] || 0) + 1;
  const ranks: Record<string, number> = Object.create(null);
  let previous = -1,
    place = 0;
  Object.entries(map)
    .sort((a, b) => b[1] - a[1])
    .forEach(([id, n], i) => {
      if (previous !== n) place = i + 1;
      previous = n;
      ranks[id] = place;
    });
  return { n: rows.length, map, ranks };
}
export function periods(rows: DocumentRow[], range: Window, span: Span) {
  const step = span === 'year' ? 12 : span === 'half' ? 6 : 3;
  const dates = ([year, month]: string[]) =>
    Number(year) * 12 + Math.floor((Number(month) - 1) / step) * step;
  const start = dates(range.from.split('-')),
    end = dates(range.to.split('-'));
  const output = [];
  for (let t = start; t <= end && output.length < 200; t += step) {
    const y = Math.floor(t / 12),
      m = t % 12;
    const label = span === 'year' ? String(y) : y + ' ' + (span === 'half' ? 'H' : 'Q') + (1 + m / step);
    const part = rows.filter((r) => dates(r.published.split('-')) === t);
    output.push({ label, ...frequencies(part) });
  }
  return output;
}
export function statistics(
  benches: Benchmark[],
  reports: DocumentRow[],
  range: Window,
  prior: Window,
  span: Span,
  shared: boolean,
) {
  let now = inPeriod(reports, range),
    then = inPeriod(reports, prior);
  if (shared) {
    const curLabs = new Set(now.map((r) => r.lab)),
      oldLabs = new Set(then.map((r) => r.lab));
    now = now.filter((r) => oldLabs.has(r.lab));
    then = then.filter((r) => curLabs.has(r.lab));
  }
  const slots = periods(now, range, span),
    a = frequencies(now),
    b = frequencies(then);
  const rate = (f: ReturnType<typeof frequencies>, id: string) =>
    f.n ? ((f.map[id] || 0) / f.n) * 100 : null;
  const sorted = benches
    .map((bench): Stat => {
      const id = bench.id,
        previous = rate(b, id),
        current = rate(a, id);
      return {
        b: bench,
        n: a.map[id] || 0,
        rank: a.ranks[id] || null,
        rate: current,
        previous,
        oldRank: b.ranks[id] || null,
        delta: previous === null || current === null ? null : current - previous,
        series: slots.map((p) => rate(p, id)),
        ranks: slots.map((p) => p.ranks[id] || null),
      };
    })
    .sort((x, y) => y.n - x.n || x.b.name.localeCompare(y.b.name, 'en'));
  return { sorted, slots, now, then };
}
export const findText = (q: string, ...fields: string[]) => {
  const norm = (s: string) => s.toLowerCase().replace(/[\s._\-’']/g, '');
  return !q.trim() || fields.some((s) => norm(s).includes(norm(q)));
};
