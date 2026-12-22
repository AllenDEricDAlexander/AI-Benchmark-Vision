import type { Batch, Bench, Score, Source } from '../contract';
import { getJSON, getText } from '../http';
import { asNumber, asText, note, type Row } from './common';

const repo = 'https://github.com/embeddings-benchmark/results';
const raw = 'https://raw.githubusercontent.com/embeddings-benchmark/results/main';

const modelKeys = [
  'BAAI__bge-m3',
  'Alibaba-NLP__gte-Qwen2-7B-instruct',
  'intfloat__e5-mistral-7b-instruct',
  'sentence-transformers__all-mpnet-base-v2',
  'sentence-transformers__all-MiniLM-L6-v2',
  'nomic-ai__nomic-embed-text-v1.5',
  'jinaai__jina-embeddings-v3',
  'openai__text-embedding-3-large',
  'openai__text-embedding-3-small',
  'Snowflake__snowflake-arctic-embed-l-v2.0',
  'Salesforce__SFR-Embedding-2_R',
  'mixedbread-ai__mxbai-embed-large-v1',
];

const tasks = [
  { id: 'mteb_arguana', name: 'ArguAna', domain: 'retrieval' },
  { id: 'mteb_nfcorpus', name: 'NFCorpus', domain: 'retrieval' },
  { id: 'mteb_scifact', name: 'SciFact', domain: 'retrieval' },
  { id: 'mteb_banking77', name: 'Banking77Classification', domain: 'embedding' },
  { id: 'mteb_stsbenchmark', name: 'STSBenchmark', domain: 'embedding' },
  { id: 'mteb_t2reranking', name: 'T2Reranking', domain: 'retrieval' },
  { id: 'mteb_miracl', name: 'MIRACLRetrieval', domain: 'retrieval' },
  { id: 'mteb_t2retrieval', name: 'T2Retrieval', domain: 'retrieval' },
];

type ResultFile = {
  dataset_revision?: string;
  mteb_version?: string;
  scores?: Record<string, Row[]>;
  test?: Row;
  dev?: Row;
  validation?: Row;
  mteb_dataset_name?: string;
};
type Task = (typeof tasks)[number];

function encodePath(path: string) {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function parseMtebResult(text: string): ResultFile {
  // Some Python-generated result files contain NaN for undefined secondary
  // statistics. Preserve quoted strings and normalize only bare numeric
  // placeholders. The main_score must still be finite.
  const json = text.replace(
    /("(?:\\.|[^"\\])*")|(?:NaN|-?Infinity)(?=\s*[,}\]])/g,
    (match, quoted: string | undefined) => quoted ?? 'null',
  );
  return JSON.parse(json) as ResultFile;
}

export function mtebScores(task: Task, modelKey: string, path: string, result: ResultFile): Score[] {
  const datasetRevision = asText(result.dataset_revision);
  const libraryVersion = asText(result.mteb_version);
  const modelRevision = path.split('/')[2];
  const model = modelKey.replace('__', '/');
  const scores: Score[] = [];
  if (!result.scores) {
    // Pre-1.12 files store metric dictionaries directly under the split.
    // We can show the explicit metric but lack the dataset/library revision.
    const split = (['test', 'dev', 'validation'] as const).find(
      (s) => result[s] && typeof result[s] === 'object',
    );
    if (!split || !result.mteb_dataset_name) throw new Error(`MTEB scores missing: ${path}`);
    const legacy = result[split]!;
    let metric = 'nDCG@10';
    let value = asNumber(legacy.ndcg_at_10);
    if (task.name === 'Banking77Classification') {
      metric = 'Accuracy';
      value = asNumber(legacy.accuracy);
    } else if (task.name === 'STSBenchmark') {
      metric = 'Cosine Spearman';
      value = asNumber((legacy.cos_sim as Row | undefined)?.spearman);
    } else if (task.name === 'T2Reranking') {
      metric = 'MAP';
      value = asNumber(legacy.map);
    }
    if (value === undefined) return [];
    return [
      {
        benchmark: task.id,
        model,
        value,
        metric,
        unit: 'score',
        url: `${repo}/blob/main/${encodePath(path)}`,
        version: 'Legacy result, dataset revision unknown',
        protocol: `MTEB legacy / ${task.name} / ${split} / ${metric}`,
        comparable: false,
        lower: false,
        organization: model.split('/')[0],
        kind: 'archive',
        notes: note([
          ['Model revision', modelRevision],
          ['Dataset name', result.mteb_dataset_name],
        ]),
      },
    ];
  }
  const split = ['test', 'dev', 'validation'].find((key) => Array.isArray(result.scores?.[key]));
  if (!split) throw new Error(`Unexpected MTEB split: ${path}`);
  for (const row of result.scores[split]) {
    const value = asNumber(row.main_score);
    const subset = asText(row.hf_subset) ?? 'unknown subset';
    const language = Array.isArray(row.languages)
      ? row.languages
          .filter((x) => typeof x === 'string')
          .sort()
          .join(', ')
      : undefined;
    if (value === undefined) throw new Error(`MTEB main_score missing: ${path}`);
    scores.push({
      benchmark: task.id,
      model,
      value,
      metric: 'MTEB main_score',
      unit: 'score',
      url: `${repo}/blob/main/${encodePath(path)}`,
      version: datasetRevision ?? 'Unknown dataset revision',
      protocol: `MTEB / ${task.name} / ${split} / ${subset} / ${language || 'unknown language'} / library ${libraryVersion ?? 'unknown'}`,
      comparable: !!datasetRevision && !!libraryVersion && !!language && subset !== 'unknown subset',
      lower: false,
      organization: model.split('/')[0],
      kind: 'official',
      notes: note([
        ['Model revision', modelRevision],
        ['Dataset revision', datasetRevision],
        ['MTEB version', libraryVersion],
      ]),
    });
  }
  return scores;
}

async function collectMteb(): Promise<Batch> {
  const license = await getText(`${raw}/LICENSE`, { maxBytes: 100_000 });
  if (!license.includes('CC0 1.0 Universal'))
    throw new Error('MTEB results repository CC0 was changed; review required');
  const paths = await getJSON<Record<string, string[]>>(`${raw}/paths.json`, { maxBytes: 15_000_000 });
  const benchmarks: Bench[] = [];
  const scores: Score[] = [];
  const warnings: string[] = [];
  for (const task of tasks) {
    const start = scores.length;
    for (const model of modelKeys) {
      const available = (paths[model] ?? []).filter(
        (path) =>
          path.startsWith(`results/${model}/`) &&
          path.endsWith(`/${task.name}.json`) &&
          /^results\/[\w.\-]+\/[\w.\-]+\/[\w.\-]+\.json$/.test(path),
      );
      // Prefer files labelled with a model revision. A second run is a
      // different evaluation; it is outside this bounded selection.
      const ranked = available.sort(
        (a, b) =>
          Number(a.split('/')[2] === 'no_revision_available') -
            Number(b.split('/')[2] === 'no_revision_available') || a.localeCompare(b),
      );
      for (const path of ranked) {
        let result: ResultFile;
        try {
          result = parseMtebResult(await getText(`${raw}/${encodePath(path)}`, { maxBytes: 5_000_000 }));
        } catch (error) {
          if (!(error instanceof Error)) throw error;
          if (process.env.CRAWL_OFFLINE && error.message.startsWith('No cached file')) {
            warnings.push(`No cached MTEB revision: ${model} / ${task.name}`);
            continue;
          }
          if (!error.message.startsWith('HTTP 404 ')) throw error;
          // The upstream paths.json index sometimes lags behind file removals.
          warnings.push(`MTEB index lists a withdrawn path: ${model} / ${task.name}`);
          continue;
        }
        const parsed = mtebScores(task, model, path, result);
        if (!parsed.length) {
          warnings.push(`No identifiable legacy metric for ${model} / ${task.name}`);
          continue;
        }
        scores.push(...parsed);
        break;
      }
    }
    if (scores.length > start) {
      benchmarks.push({ id: task.id, name: `MTEB — ${task.name}`, domain: task.domain, url: repo });
    } else {
      warnings.push(`No representative model results found for MTEB task ${task.name}`);
    }
  }
  if (!scores.length) throw new Error('No MTEB results for selected representative models');
  warnings.push(
    'Selected up to one published revision per representative model and task; no overall MTEB score is inferred.',
  );
  return { benchmarks, scores, warnings, version: 'CC0 GitHub results / representative tasks' };
}

export const mteb: Source = {
  id: 'mteb',
  name: 'MTEB benchmark results (selected tasks)',
  url: repo,
  author: 'MTEB contributors',
  license: 'CC0-1.0',
  terms: `${repo}/blob/main/LICENSE`,
  policy: 'open',
  notice:
    'Massive Text Embedding Benchmark (MTEB), results by MTEB contributors, CC0 1.0 Universal. Source: https://github.com/embeddings-benchmark/results. Adaptation: published main scores from selected representative embedding models and tasks; model revision, dataset revision, split and language retained.',
  description:
    'Representative public CC0 model scores for retrieval, reranking, classification and semantic similarity. Test split preferred, otherwise dev or validation.',
  collect: collectMteb,
};
