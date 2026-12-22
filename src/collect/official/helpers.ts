import type { Batch, Bench, Score } from '../contract';

export function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error(`Expected object for ${label}`);
  return value as Record<string, unknown>;
}

export function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || !value.length) throw new Error(`Missing or empty ${label}`);
  return value;
}

export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function req(value: unknown, label: string): string {
  const result = str(value);
  if (!result) throw new Error(`Missing ${label}`);
  return result;
}

export function metric(value: unknown, label: string, limit = 100): number {
  const result = typeof value === 'number' ? value : str(value) ? Number(value) : Number.NaN;
  if (!Number.isFinite(result) || result < 0 || result > limit)
    throw new Error(`Invalid numerical value for ${label}: ${String(value)}`);
  return result;
}

export function optionalMetric(value: unknown, label: string, limit = 100): number | undefined {
  if (value == null || value === '' || value === '—' || value === '-') return undefined;
  return metric(value, label, limit);
}

export function positiveInt(value: unknown, label: string): number {
  const result = metric(value, label, Number.MAX_SAFE_INTEGER);
  if (!Number.isInteger(result) || result < 1) throw new Error(`Invalid positive integer ${label}`);
  return result;
}

export function sourceUrl(value: unknown, fallback: string): string {
  const url = str(value);
  if (!url) return fallback;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.href;
  } catch {
    /* A non-URL placeholder has no source link. */
  }
  return fallback;
}

export function isoDate(value: unknown): string | undefined {
  const text = str(value);
  if (!text || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined;
  const parsed = new Date(text + 'T00:00:00Z');
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) return undefined;
  return text;
}

export function joined(parts: Array<string | undefined | false>): string {
  return parts.filter(Boolean).join(' · ');
}

export function finish(benchmarks: Bench[], scores: Score[], warnings?: string[]): Batch {
  if (!scores.length) throw new Error('The source contains no score observations');
  return { benchmarks, scores, warnings };
}

export const rawGithub = (repo: string, ref: string, path: string) =>
  `https://raw.githubusercontent.com/${repo}/${ref}/${path}`;
export const githubFile = (repo: string, ref: string, path: string) =>
  `https://github.com/${repo}/blob/${ref}/${path}`;
