import type { Batch, Bench, Score } from '../contract';
import { getJSON } from '../http';
import { eeeBench, numeric, str } from './metadata';
import { parquetRows } from './parquet';

const datasetId = 'evaleval/EEE_datastore';
const repo = 'https://huggingface.co/datasets/' + datasetId;
type Manifest = { created_at?: string; aggregate_file_count?: number; benchmark_count?: number };
type TreeEntry = { type: string; path: string };

// Directly identified restricted aggregate API mirrors and explicitly per-item views
// are excluded from our local score sampling.
function excluded(collection: string) {
  return ['artificial-analysis-llms', 'llm-stats', 'councilof-ai__gspc-peritem-rows'].includes(
    collection.toLowerCase(),
  );
}

function collectionUrl(revision: string, collection: string, route: 'resolve' | 'blob') {
  return (
    repo +
    '/' +
    route +
    '/' +
    revision +
    '/viewer_parquets/' +
    encodeURIComponent(collection) +
    '/dataset.parquet'
  );
}

export function parseEeeView(rows: Record<string, unknown>[], collection: string, revision: string) {
  const benches = new Map<string, Bench>();
  const scores: Score[] = [];
  const distinct = new Set<string>();
  let invalid = 0,
    duplicates = 0;
  const link = collectionUrl(revision, collection, 'blob');
  for (const row of rows) {
    // Only scalar aggregate observations from the publisher's documented viewer sample.
    const model = str(row.model_id) || str(row.model_name);
    const evaluation = str(row.evaluation_name);
    const runId = str(row.evaluation_id);
    const value = numeric(row.score);
    if (!model || !evaluation || !runId || value === undefined) {
      invalid++;
      continue;
    }
    const dataset = str(row.dataset_name) || collection;
    const bench = eeeBench(collection, dataset, link);
    if (!benches.has(bench.id)) benches.set(bench.id, bench);
    const metric = str(row.metric_name) || str(row.metric_id) || evaluation;
    const unit = str(row.metric_unit) || 'original';
    const lower = typeof row.lower_is_better === 'boolean' ? row.lower_is_better : undefined;
    const source = str(row.source_name) || collection;
    const evaluator = str(row.source_organization_name);
    const protocol = [
      'EEE viewer ' + collection,
      'dataset ' + dataset,
      'evaluation ' + evaluation,
      'source ' + source,
      evaluator ? 'evaluator ' + evaluator : undefined,
      str(row.eval_library_name) ? 'library ' + str(row.eval_library_name) : undefined,
      str(row.eval_library_version) ? 'library version ' + str(row.eval_library_version) : undefined,
      str(row.inference_platform) ? 'platform ' + str(row.inference_platform) : undefined,
      str(row.metric_id) ? 'metric ' + str(row.metric_id) : undefined,
      str(row.score_type) ? 'score type ' + str(row.score_type) : undefined,
      str(row.min_score) !== undefined && str(row.max_score) !== undefined
        ? 'range ' + str(row.min_score) + '–' + str(row.max_score)
        : undefined,
    ]
      .filter(Boolean)
      .join(' / ');
    const score: Score = {
      benchmark: bench.id,
      model,
      value,
      metric,
      unit,
      lower,
      url: link,
      version: collection + ' / ' + dataset,
      protocol,
      organization: str(row.model_developer),
      comparable: false,
      noExport: true,
      kind: 'archive',
      notes: [
        'EEE sample record: ' + runId,
        str(row.evaluator_relationship)
          ? 'evaluator relationship: ' + str(row.evaluator_relationship)
          : undefined,
        str(row.retrieved_timestamp) ? 'retrieved timestamp: ' + str(row.retrieved_timestamp) : undefined,
        'Citation points to pinned aggregate viewer; original run details may require the EEE datastore.',
      ]
        .filter(Boolean)
        .join(' · '),
    };
    const key = JSON.stringify(score);
    if (distinct.has(key)) {
      duplicates++;
      continue;
    }
    distinct.add(key);
    scores.push(score);
  }
  return { benchmarks: [...benches.values()], scores, invalid, duplicates };
}

export async function collectEee(): Promise<Batch> {
  const meta = await getJSON<{ sha: string }>(
    'https://huggingface.co/api/datasets/' + datasetId + '?expand%5B%5D=sha',
    { maxBytes: 100_000 },
  );
  if (!/^[a-f0-9]{40}$/i.test(meta.sha || '')) throw new Error('EEE dataset revision missing');
  const revision = meta.sha;
  const tree = await getJSON<TreeEntry[]>(
    'https://huggingface.co/api/datasets/' + datasetId + '/tree/' + revision + '/viewer_parquets',
    { maxBytes: 2_000_000 },
  );
  if (!Array.isArray(tree) || !tree.length) throw new Error('EEE viewer collection directory empty');
  const collections = [
    ...new Set(
      tree
        .filter(
          (file) =>
            file?.type === 'directory' &&
            typeof file.path === 'string' &&
            /^viewer_parquets\/[^/]+$/.test(file.path),
        )
        .map((file) => file.path.slice('viewer_parquets/'.length)),
    ),
  ];
  if (!collections.length) throw new Error('No EEE viewer collection directories');
  let manifest: Manifest = {};
  try {
    manifest = await getJSON<Manifest>(repo + '/resolve/' + revision + '/flat/latest_manifest.json', {
      maxBytes: 100_000,
    });
  } catch {
    /* Coverage remains explicit as the viewer tree count. */
  }
  const benches = new Map<string, Bench>();
  const scores: Score[] = [];
  const warnings: string[] = [];
  let success = 0,
    empty = 0,
    failed = 0,
    skipped = 0,
    invalid = 0,
    duplicates = 0,
    halted = false;
  // Fetch the most-used benchmarks first, then cover every eligible aggregate view.
  const priority = [
    'terminal-bench-2.0',
    'terminalbench',
    'hle',
    'gpqa-diamond',
    'gpqa_diamond',
    'swe-bench-verified-leaderboard',
    'swebenchpro',
    'livecodebenchpro',
    'gsm8k',
    'mmlu-pro',
    'MMLU-Pro',
    'hfopenllm_v2',
    'GAIA',
    'frontiermath',
    'IFEval',
    'helm_mmlu',
    'livebench',
    'matharena',
  ];
  const ordered = [
    ...priority.filter((collection) => collections.includes(collection)),
    ...collections.filter((collection) => !priority.includes(collection)),
  ];
  for (const collection of ordered) {
    if (excluded(collection) || halted) {
      skipped++;
      continue;
    }
    try {
      const result = parseEeeView(
        await parquetRows(collectionUrl(revision, collection, 'resolve'), 100),
        collection,
        revision,
      );
      invalid += result.invalid;
      duplicates += result.duplicates;
      if (!result.scores.length) {
        empty++;
        continue;
      }
      success++;
      for (const bench of result.benchmarks) {
        const last = benches.get(bench.id);
        if (!last) benches.set(bench.id, bench);
        else last.aliases = [...new Set([...(last.aliases || []), ...(bench.aliases || [])])];
      }
      scores.push(...result.scores);
    } catch (error) {
      failed++;
      const message = error instanceof Error ? error.message : String(error);
      warnings.push(collection + ': ' + message);
      if (/\bHTTP 429\b/i.test(message)) halted = true;
    }
  }
  if (!success && failed)
    throw new Error('No EEE aggregate views succeeded: ' + warnings.slice(0, 3).join('; '));
  warnings.unshift(
    `Every Eval Ever: ${collections.length} aggregate viewer collections (${success} loaded, ${empty} empty, ${failed} failed, ${skipped} skipped). ${scores.length} observations, ${duplicates} exact duplicates and ${invalid} invalid scalar rows excluded. The viewer is limited to 100 aggregate rows per collection. ` +
      (manifest.aggregate_file_count
        ? `The upstream manifest ${manifest.created_at || ''} lists ${manifest.aggregate_file_count} aggregate JSON files across ${manifest.benchmark_count || 'unknown'} collections; those files are outside this sample.`
        : 'Full aggregate count unavailable.'),
    'Excluded the two restricted API mirrors Artificial Analysis and LLM Stats, plus the explicitly per-item view. Individual records retain upstream terms; source-specific evaluation details can be missing in the viewer.',
  );
  return { benchmarks: [...benches.values()], scores, warnings, version: revision };
}
