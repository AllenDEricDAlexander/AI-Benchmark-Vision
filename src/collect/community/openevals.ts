import type { Batch, Score } from '../contract';
import { getJSON } from '../http';
import { canonical, numeric, str } from './metadata';
import { parquetRows } from './parquet';

const repo = 'https://huggingface.co/datasets/OpenEvals/leaderboard-data';
const datasetId = 'OpenEvals/leaderboard-data';

const columns: Record<string, string> = {
  aime2026_score: 'aime',
  evasionBench_score: 'evasionbench',
  gpqa_score: 'gpqa',
  gsm8k_score: 'gsm8k',
  hle_score: 'hle',
  hmmt2026_score: 'hmmt',
  mmluPro_score: 'mmlu_pro',
  olmOcr_score: 'olmocr_bench',
  swePro_score: 'swe_bench_pro',
  sweVerified_score: 'swe_bench_verified',
  terminalBench_score: 'terminal_bench',
};

export function parseOpenEvals(rows: Record<string, unknown>[], revision: string): Batch {
  if (!rows.length) throw new Error('OpenEvals Parquet is empty');
  const scores: Score[] = [];
  const used = new Set<string>();
  let invalid = 0;
  const fileUrl = repo + '/blob/' + revision + '/data/train-00000-of-00001.parquet';
  for (const row of rows) {
    const model = str(row.model_name) || str(row.model_id);
    if (!model) {
      invalid++;
      continue;
    }
    for (const [column, benchmark] of Object.entries(columns)) {
      if (row[column] === null || row[column] === undefined || row[column] === '') continue;
      const value = numeric(row[column]);
      if (value === undefined) {
        invalid++;
        continue;
      }
      used.add(benchmark);
      scores.push({
        benchmark,
        model,
        value,
        metric: 'Score',
        unit: '%',
        url: fileUrl,
        organization: str(row.provider),
        version: column,
        protocol: 'OpenEvals aggregated column / ' + column + ' / original protocol not stated',
        comparable: false,
        noExport: true,
        kind: 'archive',
        notes:
          'OpenEvals Parquet; upstream result method and individual evidence URL absent. Model ID: ' +
          (str(row.model_id) || model),
      });
    }
  }
  if (!scores.length) throw new Error('OpenEvals has no recognized single-benchmark score columns');
  const benchmarks = [...used].map((id) => ({ ...canonical[id], url: repo }));
  return {
    benchmarks,
    scores,
    version: revision,
    warnings: [
      `OpenEvals: ${rows.length} model records, ${used.size} recognized individual score columns, ${scores.length} non-null observations. Cross-benchmark aggregate_score excluded. ${invalid} malformed values skipped. Dataset is MIT; source terms and protocols are not certified.`,
    ],
  };
}

export async function collectOpenEvals(): Promise<Batch> {
  const meta = await getJSON<{ sha: string }>(
    'https://huggingface.co/api/datasets/' + datasetId + '?expand%5B%5D=sha',
    { maxBytes: 100_000 },
  );
  if (!/^[a-f0-9]{40}$/i.test(meta.sha || '')) throw new Error('OpenEvals revision missing');
  const rows = await parquetRows(repo + '/resolve/' + meta.sha + '/data/train-00000-of-00001.parquet', 5000);
  return parseOpenEvals(rows, meta.sha);
}
