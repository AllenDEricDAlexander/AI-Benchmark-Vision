import type { Batch, Bench, Score, Source } from '../contract';
import { getJSON } from '../http';
import { asNumber, asText, note, type Row } from './common';

const dataset = 'https://huggingface.co/datasets/mteb/results';
const selected = [
  { id: 'mteb_arguana', name: 'MTEB — ArguAna', task: 'ArguAna', domain: 'retrieval' },
  { id: 'mteb_nfcorpus', name: 'MTEB — NFCorpus', task: 'NFCorpus', domain: 'retrieval' },
  { id: 'mteb_scifact', name: 'MTEB — SciFact', task: 'SciFact', domain: 'retrieval' },
  {
    id: 'mteb_banking77',
    name: 'MTEB — Banking77Classification',
    task: 'Banking77Classification',
    domain: 'embedding',
  },
  { id: 'mteb_stsbenchmark', name: 'MTEB — STSBenchmark', task: 'STSBenchmark', domain: 'embedding' },
];

type Page = {
  rows: Array<{ row_idx: number; row: Row; truncated_cells?: string[] }>;
  num_rows_total: number;
  partial?: boolean;
};
export function mtebViewerScore(
  task: string,
  benchmark: string,
  row: Row,
  rowIndex: number,
  revision: string,
): Score {
  const model = asText(row.model_name);
  const value = asNumber(row.score);
  const split = asText(row.split);
  const subset = asText(row.subset);
  const languages = Array.isArray(row.language)
    ? row.language
        .filter((x) => typeof x === 'string')
        .sort()
        .join(', ')
    : undefined;
  if (!model || value === undefined || row.task_name !== task || split !== 'test' || row.is_public !== true) {
    throw new Error(`Invalid or non-public MTEB viewer score: ${task} row ${rowIndex}`);
  }
  return {
    benchmark,
    model,
    value,
    metric: 'MTEB published score',
    unit: 'score',
    url: `${dataset}/viewer/default/train?row=${rowIndex}`,
    version: revision,
    kind: 'archive',
    lower: false,
    comparable: false,
    protocol: `MTEB viewer selected public aggregates / ${task} / ${split} / ${subset ?? 'unknown subset'} / ${languages ?? 'unknown language'}`,
    organization: model.includes('/') ? model.split('/')[0] : undefined,
    notes: note([
      ['Dataset row', rowIndex],
      ['Model revision', row.model_revision],
      ['Trained on benchmark', row.trained_on],
      ['Experiment', row.experiments],
      ['Experiment ID', row._experiment_id],
    ]),
  };
}

function query(task: string, offset: number) {
  const url = new URL('https://datasets-server.huggingface.co/filter');
  url.search = new URLSearchParams({
    dataset: 'mteb/results',
    config: 'default',
    split: 'train',
    where: `"task_name"='${task}' AND "split"='test' AND "is_public"=true`,
    offset: String(offset),
    length: '100',
  }).toString();
  return url.toString();
}

async function collectMtebViewer(): Promise<Batch> {
  const sourceRevision = (await getJSON<{ sha: string }>('https://huggingface.co/api/datasets/mteb/results'))
    .sha;
  if (!/^[a-f0-9]{40}$/i.test(sourceRevision)) throw new Error('MTEB viewer dataset revision missing');
  const benchmarks: Bench[] = [];
  const scores: Score[] = [];
  const warnings: string[] = [];
  for (const entry of selected) {
    const first = await getJSON<Page>(query(entry.task, 0), { ttl: 86400, maxBytes: 2_000_000 });
    const count = first.num_rows_total;
    const pageSize = 100;
    if (!Number.isSafeInteger(count) || count < 0 || count > 5000 || first.partial)
      throw new Error(`Incomplete or oversized MTEB viewer results: ${entry.task}`);
    if (count === 0) {
      warnings.push(`No public/test scores found in viewer for ${entry.task}`);
      continue;
    }
    const seen = new Set<number>();
    for (let offset = 0; offset < count; offset += pageSize) {
      const page =
        offset === 0
          ? first
          : await getJSON<Page>(query(entry.task, offset), { ttl: 86400, maxBytes: 2_000_000 });
      if (
        page.partial ||
        page.num_rows_total !== count ||
        page.rows.length !== Math.min(pageSize, count - offset)
      ) {
        throw new Error(`MTEB viewer pagination changed or incomplete: ${entry.task}`);
      }
      for (const { row, row_idx, truncated_cells } of page.rows) {
        if (!Number.isSafeInteger(row_idx) || seen.has(row_idx) || truncated_cells?.length) {
          throw new Error(`MTEB viewer duplicate or truncated row in ${entry.task}`);
        }
        scores.push(mtebViewerScore(entry.task, entry.id, row, row_idx, sourceRevision));
        seen.add(row_idx);
      }
    }
    benchmarks.push({ id: entry.id, name: entry.name, domain: entry.domain, url: dataset });
  }
  if (!scores.length) throw new Error('No public MTEB viewer scores');
  warnings.push(
    'Selected public test aggregate rows only. The viewer does not supply individual dataset revisions or a separate data license; evidence remains local. Source revision describes the result table, not individual task versions.',
  );
  return { benchmarks, scores, version: sourceRevision, warnings };
}

export const mtebViewer: Source = {
  id: 'mteb_viewer',
  name: 'MTEB results (HF public task aggregates)',
  url: dataset,
  author: 'MTEB contributors',
  license: 'Dataset license unspecified',
  terms: dataset,
  policy: 'local',
  description:
    'All public test rows for five representative MTEB tasks from the official HF dataset viewer. Includes model revision, languages and training-overlap annotation.',
  collect: collectMtebViewer,
};
