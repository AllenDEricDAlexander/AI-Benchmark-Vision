import { unzipSync } from 'fflate';
import { parse } from 'csv-parse/sync';
import type { Batch, Bench, Score, Source } from '../contract';
import { bytes } from '../http';
import { asDate, asNumber, asText, ccBy4, ccBy4Url, note, type Row } from './common';

const website = 'https://epoch.ai/benchmarks/use-this-data';
const archive = 'https://epoch.ai/data/benchmark_data.zip';

type Task = {
  file: string;
  id: string;
  name: string;
  domain: string;
  version?: string;
  metric?: string;
  unit?: string;
  lower?: boolean;
};

// Epoch AI identifies internal evaluations by their file names. External runs
// and model metadata are excluded from this adapter's CC BY output.
const tasks: Task[] = [
  { file: 'gpqa_diamond', id: 'gpqa_diamond', name: 'GPQA Diamond', domain: 'science' },
  { file: 'math_level_5', id: 'math_level_5', name: 'MATH level 5', domain: 'math' },
  {
    file: 'swe_bench_verified',
    id: 'swe_bench_verified',
    name: 'SWE-bench Verified',
    domain: 'coding_agent',
  },
  {
    file: 'otis_mock_aime_2024_2025',
    id: 'otis_mock_aime_2024_2025',
    name: 'OTIS Mock AIME 2024–2025',
    domain: 'math',
  },
  {
    file: 'frontiermath',
    id: 'frontiermath',
    name: 'FrontierMath',
    domain: 'math',
    version: 'Tiers 1–3 · 2025-02-28',
  },
  {
    file: 'frontiermath_tier_4',
    id: 'frontiermath',
    name: 'FrontierMath',
    domain: 'math',
    version: 'Tier 4 · 2025-07-01',
  },
  {
    file: 'frontiermath_tiers_1_3_v2',
    id: 'frontiermath',
    name: 'FrontierMath',
    domain: 'math',
    version: 'Tiers 1–3 · v2',
  },
  {
    file: 'frontiermath_tier_4_v2',
    id: 'frontiermath',
    name: 'FrontierMath',
    domain: 'math',
    version: 'Tier 4 · v2',
  },
  { file: 'ebr_bench', id: 'ebr_bench', name: 'EBR-bench', domain: 'agent' },
  { file: 'simpleqa_verified', id: 'simpleqa_verified', name: 'SimpleQA Verified', domain: 'factuality' },
  { file: 'chess_puzzles', id: 'chess_puzzles', name: 'Chess Puzzles', domain: 'reasoning' },
  {
    file: 'precision_chess',
    id: 'precision_chess',
    name: 'Precision Chess',
    domain: 'reasoning',
    metric: 'Mean centipawn loss',
    unit: 'centipawns',
    lower: true,
  },
  {
    file: 'mystery_game_puzzles',
    id: 'mystery_game_puzzles',
    name: 'Mystery Game Puzzles',
    domain: 'reasoning',
  },
  { file: 'mirrorcode', id: 'mirrorcode', name: 'MirrorCode', domain: 'coding_agent' },
  {
    file: 'frontiermath_erdos',
    id: 'frontiermath_erdos',
    name: 'FrontierMath: Open Problems (Erdős)',
    domain: 'math',
  },
  {
    file: 'furniture_assembly',
    id: 'furniture_assembly',
    name: 'Furniture Assembly',
    domain: 'spatial_reasoning',
  },
  { file: 'spireclimb', id: 'spireclimb', name: 'SpireClimb', domain: 'agent', version: 'Aggregate' },
  {
    file: 'spireclimb_sts1_a20_heart',
    id: 'spireclimb',
    name: 'SpireClimb',
    domain: 'agent',
    version: 'Slay the Spire 1 A20 Heart',
  },
  {
    file: 'spireclimb_sts2_a10',
    id: 'spireclimb',
    name: 'SpireClimb',
    domain: 'agent',
    version: 'Slay the Spire 2 A10',
  },
];

function records(data: Uint8Array): Row[] {
  return parse(Buffer.from(data), { columns: true, bom: true, skip_empty_lines: true });
}

export function epochScores(task: Task, rows: Row[]): Score[] {
  const seen = new Set<string>();
  return rows.map((row) => {
    const model = asText(row['Model version']);
    const value = asNumber(row.mean_score);
    const runId = asText(row.id);
    if (!model || value === undefined || !runId || seen.has(runId)) {
      throw new Error(`Invalid or duplicate Epoch run in ${task.file}`);
    }
    seen.add(runId);
    if (!task.unit && (value < 0 || value > 1)) {
      throw new Error(`Unexpected score scale in ${task.file}`);
    }
    const viewer = asText(row['Log viewer']);
    return {
      benchmark: task.id,
      model,
      value,
      metric: task.metric ?? 'Mean score',
      unit: task.unit ?? 'proportion',
      version: task.version ?? 'Epoch evaluation',
      url: viewer && viewer.startsWith('https://logs.epoch.ai/') ? viewer : website,
      protocol: `Epoch AI internal evaluation / ${task.file}`,
      comparable: true,
      lower: task.lower ?? false,
      kind: 'independent',
      reported: asDate(row['Started at']),
      modelReleased: asDate(row['Release date']),
      organization: asText(row.Organization),
      notes: note([
        ['Run ID', runId],
        ['Standard error', row.stderr],
        ['Best score across scorers', row['Best score (across scorers)']],
        ['Model release date', row['Release date']],
        ['Evaluation started', row['Started at']],
      ]),
    };
  });
}

async function collectEpoch(): Promise<Batch> {
  const payload = await bytes(archive, { maxBytes: 16_000_000 });
  const archiveEntries = unzipSync(payload, {
    filter: (file) =>
      tasks.some((task) => file.name === `${task.file}.csv`) ||
      ['README.md', 'epoch_capabilities_index/eci_scores.csv'].includes(file.name),
  });
  const readme = archiveEntries['README.md'];
  if (!readme || !Buffer.from(readme).toString('utf8').includes(ccBy4Url)) {
    throw new Error('Epoch data archive does not contain the expected CC BY 4.0 statement');
  }
  const benchmarks = new Map<string, Bench>();
  const scores: Score[] = [];
  for (const task of tasks) {
    const data = archiveEntries[`${task.file}.csv`];
    if (!data) throw new Error(`Epoch internal dataset missing: ${task.file}`);
    const rows = records(data);
    if (!rows.length) throw new Error(`Epoch internal dataset empty: ${task.file}`);
    if (!benchmarks.has(task.id)) {
      benchmarks.set(task.id, { id: task.id, name: task.name, domain: task.domain, url: website });
    }
    scores.push(...epochScores(task, rows));
  }

  // This is a composite model-capability estimate using a mix of internal
  // and external inputs. Keep it available for research with noExport.
  const eci = archiveEntries['epoch_capabilities_index/eci_scores.csv'];
  if (eci) {
    const id = 'epoch_capabilities_index';
    benchmarks.set(id, {
      id,
      name: 'Epoch Capabilities Index (ECI)',
      domain: 'general',
      url: 'https://epoch.ai/eci',
    });
    for (const row of records(eci)) {
      const model = asText(row.Model);
      const value = asNumber(row.eci);
      if (!model || value === undefined) continue;
      scores.push({
        benchmark: id,
        model,
        value,
        metric: 'ECI',
        unit: 'points',
        url: 'https://epoch.ai/eci',
        version: 'Published estimate',
        protocol: 'Epoch AI Capabilities Index / composite',
        comparable: true,
        kind: 'independent',
        noExport: true,
        organization: asText(row.Organization),
        notes: note([
          ['Model date', row.date],
          ['CI lower', row.eci_ci_low],
          ['CI upper', row.eci_ci_high],
        ]),
      });
    }
  }
  const lastRun = scores.reduce(
    (latest, score) => (score.reported && score.reported > latest ? score.reported : latest),
    '',
  );
  return {
    benchmarks: [...benchmarks.values()],
    scores,
    version: lastRun || undefined,
    warnings: [
      'Included internal evaluation runs only. Composite ECI is marked local because it includes external inputs. External run files are excluded.',
    ],
  };
}

export const epoch: Source = {
  id: 'epoch',
  name: 'Epoch AI Capabilities & benchmarking',
  url: website,
  author: 'Epoch AI',
  license: ccBy4,
  terms: ccBy4Url,
  policy: 'open',
  description:
    'Epoch AI internal aggregate evaluations. External runs and underlying evaluation questions are excluded.',
  notice:
    'Epoch AI, Capabilities & benchmarking (online resource). Source: https://epoch.ai/benchmarks/use-this-data. Epoch AI data is licensed CC BY 4.0. Adaptation: selected internal mean scores, original units and evaluation conditions retained. The ECI composite, which uses external inputs, is excluded from export.',
  collect: collectEpoch,
};
