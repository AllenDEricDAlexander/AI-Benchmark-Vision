import type { Batch, Bench, Score } from '../contract';
import { getJSON } from '../http';
import { canonical, hfBench, numeric, str, webUrl } from './metadata';

const directoryUrl = 'https://huggingface.co/api/datasets?filter=benchmark:official';
type Dataset = {
  id: string;
  tags?: string[];
  private?: boolean;
  disabled?: boolean;
};

export function parseHfRows(
  payload: unknown,
  dataset: string,
  base: Bench,
): { scores: Score[]; additional: Bench[]; invalid: number } {
  if (!Array.isArray(payload)) throw new Error('Expected leaderboard array');
  const scores: Score[] = [];
  const additional: Bench[] = [];
  let invalid = 0;
  for (const item of payload) {
    if (!item || typeof item !== 'object') {
      invalid++;
      continue;
    }
    const model = str(item.modelId ?? item.model_id);
    const value = numeric(item.value);
    const sourceRank = numeric(item.rank);
    if (
      !model ||
      value === undefined ||
      sourceRank === undefined ||
      !Number.isInteger(sourceRank) ||
      sourceRank < 1 ||
      typeof item.verified !== 'boolean'
    ) {
      invalid++;
      continue;
    }
    const notes = str(item.notes);
    let benchmark = base.id;
    // The GPQA dataset contains multiple splits; a Diamond claim must be explicit.
    if (
      benchmark === 'gpqa' &&
      (/\bgpqa[\s_-]*diamond\b/i.test(notes || '') ||
        /\bgpqa[\s_-]*diamond\b/i.test(str(item.filename) || ''))
    ) {
      benchmark = 'gpqa_diamond';
      if (!additional.length) additional.push({ ...canonical.gpqa_diamond, url: base.url });
    }
    const original = webUrl(item.source?.url);
    const lower = typeof item.lower_is_better === 'boolean' ? item.lower_is_better : undefined;
    const score: Score = {
      benchmark,
      model,
      value,
      metric: 'Leaderboard score',
      unit: 'original',
      url: original || 'https://huggingface.co/datasets/' + dataset,
      version: dataset,
      protocol: 'HF leaderboard / ' + dataset + (notes ? ' / ' + notes : ' / protocol unreported'),
      comparable: false,
      lower,
      organization: model.includes('/') ? model.split('/')[0] : undefined,
      verified: item.verified,
      sourceRank,
      kind: 'community',
      noExport: true,
      notes: [
        notes,
        str(item.source?.name),
        str(item.filename) ? 'Result file: ' + str(item.filename) : undefined,
        item.pullRequest ? 'Submission PR #' + item.pullRequest : undefined,
        original ? undefined : 'Original URL missing; benchmark data page linked.',
      ]
        .filter(Boolean)
        .join(' · '),
    };
    scores.push(score);
  }
  // HF returns sequential ranks even when scores tie. Equal-score ordering may change
  // between requests, so use the lowest occupied source rank in each tie group.
  const minRanks = new Map<string, number>();
  for (const score of scores) {
    const key = JSON.stringify([score.value, score.lower]);
    minRanks.set(key, Math.min(minRanks.get(key) ?? score.sourceRank!, score.sourceRank!));
  }
  for (const score of scores) score.sourceRank = minRanks.get(JSON.stringify([score.value, score.lower]));
  scores.sort((a, b) => a.sourceRank! - b.sourceRank! || JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return { scores, additional, invalid };
}

export async function collectHf(): Promise<Batch> {
  const list = await getJSON<Dataset[]>(directoryUrl, { maxBytes: 2_000_000 });
  if (!Array.isArray(list) || !list.length)
    throw new Error('Empty or invalid HF official benchmark directory');
  const datasets = list.filter(
    (x) => x && typeof x.id === 'string' && /^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(x.id),
  );
  if (!datasets.length || datasets.length !== list.length)
    throw new Error('Unexpected HF dataset directory entries');
  const benches = new Map<string, Bench>();
  const scores: Score[] = [];
  const warnings: string[] = [];
  const attempted = new Set<string>();
  let completed = 0,
    empty = 0,
    failed = 0,
    skipped = 0,
    halted = false;
  for (const dataset of datasets) {
    if (attempted.has(dataset.id)) continue;
    attempted.add(dataset.id);
    const bench = hfBench(dataset.id, dataset.tags ?? []);
    const previous = benches.get(bench.id);
    if (!previous) benches.set(bench.id, bench);
    else previous.aliases = [...new Set([...(previous.aliases ?? []), ...(bench.aliases ?? [])])];
    if (dataset.private || dataset.disabled || halted) {
      skipped++;
      continue;
    }
    const endpoint = 'https://huggingface.co/api/datasets/' + dataset.id + '/leaderboard';
    try {
      const parsed = parseHfRows(
        await getJSON(endpoint, { maxBytes: 8_000_000, timeout: 30_000 }),
        dataset.id,
        bench,
      );
      if (parsed.invalid) warnings.push(dataset.id + ': invalid score rows ' + parsed.invalid);
      if (parsed.additional.length)
        for (const added of parsed.additional) {
          if (!benches.has(added.id)) benches.set(added.id, added);
        }
      if (!parsed.scores.length && parsed.invalid) throw new Error('All leaderboard rows invalid');
      if (!parsed.scores.length) empty++;
      else {
        completed++;
        scores.push(...parsed.scores);
      }
    } catch (error) {
      failed++;
      const message = error instanceof Error ? error.message : String(error);
      warnings.push(dataset.id + ': ' + message);
      if (/\bHTTP 429\b/i.test(message)) halted = true;
      // A gated score endpoint can return 401/403. No credentials or alternative route is used.
    }
  }
  if (!completed && failed)
    throw new Error('No HF leaderboards succeeded: ' + warnings.slice(0, 3).join('; '));
  warnings.unshift(
    `HF official directory: ${attempted.size} dataset IDs; ${completed} with results, ${empty} empty, ${failed} failed, ${skipped} skipped. Rankings retain ties; score provenance and dataset versions differ. Protocols are kept for reference only.`,
  );
  return { benchmarks: [...benches.values()], scores, warnings, version: 'official-registered-datasets' };
}
