import type { Batch, Bench, Score, Source } from '../contract';
import { bytes, getJSON } from '../http';
import { asDate, asNumber, asText, note, parquetRows, type Row } from './common';

const dataset = 'https://huggingface.co/datasets/open-llm-leaderboard/contents';
const api = 'https://huggingface.co/api/datasets/open-llm-leaderboard/contents';

// The Open LLM Leaderboard v2 renders normalized scores but the Raw
// columns store the original harness metric. Keep the raw values.
const tasks = [
  {
    id: 'ifeval',
    name: 'IFEval',
    domain: 'instruction_following',
    column: 'IFEval Raw',
    metric: 'Strict accuracy',
  },
  { id: 'bbh', name: 'BBH', domain: 'reasoning', column: 'BBH Raw', metric: 'Normalized accuracy' },
  {
    id: 'math_level_5',
    name: 'MATH level 5',
    domain: 'math',
    column: 'MATH Lvl 5 Raw',
    metric: 'Exact match',
  },
  { id: 'gpqa', name: 'GPQA (full)', domain: 'science', column: 'GPQA Raw', metric: 'Normalized accuracy' },
  { id: 'musr', name: 'MuSR', domain: 'reasoning', column: 'MUSR Raw', metric: 'Normalized accuracy' },
  { id: 'mmlu_pro', name: 'MMLU-Pro', domain: 'knowledge', column: 'MMLU-PRO Raw', metric: 'Accuracy' },
];

export function openLLMScores(rows: Row[], offset = 0): Score[] {
  const scores: Score[] = [];
  for (const [index, row] of rows.entries()) {
    const model = asText(row.fullname);
    const precision = asText(row.Precision);
    if (!model || !precision) throw new Error('Open LLM Leaderboard model or precision missing');
    const modelRevision = asText(row['Model sha']);
    const chatTemplate = typeof row['Chat Template'] === 'boolean' ? String(row['Chat Template']) : 'unknown';
    for (const task of tasks) {
      const value = asNumber(row[task.column]);
      if (value === undefined) continue;
      if (value < 0 || value > 1) throw new Error(`Unexpected Open LLM raw value: ${task.column}`);
      scores.push({
        benchmark: task.id,
        model,
        value,
        metric: task.metric,
        unit: 'proportion',
        url: `${dataset}/viewer/default/train?row=${offset + index}`,
        protocol: `Open LLM Leaderboard v2 / ${task.column} / precision=${precision} / chat_template=${chatTemplate}`,
        version: 'Open LLM Leaderboard v2',
        comparable: row.Flagged === false && chatTemplate !== 'unknown',
        lower: false,
        kind: 'archive',
        organization: model.includes('/') ? model.split('/')[0] : undefined,
        reported: asDate(row['Submission Date']),
        notes: note([
          ['Dataset row', offset + index],
          ['Evaluation ID', row.eval_name],
          ['Model revision', modelRevision],
          ['Flagged', row.Flagged],
          ['Model license', row['Hub License']],
          ['Normalized leaderboard score', row[task.column.replace(/ Raw$/, '')]],
        ]),
      });
    }
  }
  return scores;
}

async function collectOpenLLM(): Promise<Batch> {
  const info = await getJSON<{ sha: string; siblings: Array<{ rfilename: string }> }>(api, {
    maxBytes: 1_500_000,
  });
  if (!/^[a-f\d]{40}$/i.test(info.sha)) throw new Error('Open LLM archive revision missing');
  const files = info.siblings
    .map((f) => f.rfilename)
    .filter((f) => /^data\/train-\d+-of-\d+\.parquet$/.test(f))
    .sort();
  if (!files.length) throw new Error('Open LLM archive parquet not found');
  const benchmarks: Bench[] = tasks.map(({ id, name, domain }) => ({ id, name, domain, url: dataset }));
  const scores: Score[] = [];
  let offset = 0;
  for (const file of files) {
    const rows = await parquetRows(
      await bytes(`${dataset}/resolve/${info.sha}/${file}`, { maxBytes: 25_000_000, ttl: 365 * 86400 }),
      20_000,
    );
    scores.push(...openLLMScores(rows, offset));
    offset += rows.length;
    if (scores.length > 100_000) throw new Error('Open LLM archive is larger than configured limit');
  }
  return {
    benchmarks,
    scores,
    version: info.sha,
    warnings: [
      'Retired leaderboard archive; no independent redistribution license is stated on the dataset card. Local research only.',
    ],
  };
}

export const openLLM: Source = {
  id: 'open_llm_archive',
  name: 'Hugging Face Open LLM Leaderboard v2 (archive)',
  url: dataset,
  author: 'Hugging Face Open LLM Leaderboard team',
  license: 'Unspecified data license',
  terms: dataset,
  policy: 'local',
  description:
    'Archived model evaluation results for six benchmarks (retired in 2025). Original raw metric, precision, revision and chat template retained.',
  collect: collectOpenLLM,
};
