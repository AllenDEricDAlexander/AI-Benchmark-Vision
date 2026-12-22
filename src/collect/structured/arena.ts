import type { Bench, Batch, Score, Source } from '../contract';
import { bytes, getJSON } from '../http';
import {
  asDate,
  asNumber,
  asText,
  ccBy4,
  ccBy4Url,
  displayName,
  note,
  parquetRows,
  type Row,
} from './common';

const datasetUrl = 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset';
const apiUrl = 'https://huggingface.co/api/datasets/lmarena-ai/leaderboard-dataset';

type DatasetInfo = {
  sha: string;
  siblings: Array<{ rfilename: string }>;
  cardData?: {
    license?: string;
    configs?: Array<{ config_name: string }>;
    dataset_info?: Array<{ config_name: string; splits: Array<{ name: string; num_examples: number }> }>;
  };
};

function benchmarkFor(config: string): Bench {
  const id = config === 'text' ? 'chatbot_arena' : config === 'webdev' ? 'code_arena' : `arena_${config}`;
  const title =
    config === 'text'
      ? 'Chatbot Arena'
      : config === 'webdev'
        ? 'Code Arena'
        : `Arena — ${displayName(config)}`;
  return {
    id,
    name: title,
    domain: 'human_preference',
    url: datasetUrl,
    description: `Arena official leaderboard, configuration ${config}`,
  };
}

export function arenaScores(config: string, rows: Row[]): Score[] {
  const benchmark = benchmarkFor(config).id;
  const scores: Score[] = [];
  for (const row of rows) {
    const model = asText(row.model_name);
    const category = asText(row.category);
    const date = asDate(row.leaderboard_publish_date);
    const sourceRank = asNumber(row.rank);
    const rating = asNumber(row.rating);
    const index = asNumber(row.index_score);
    const ips = asNumber(row.score);
    const value = rating ?? index ?? ips;
    if (
      !model ||
      !category ||
      !date ||
      value === undefined ||
      sourceRank === undefined ||
      !Number.isInteger(sourceRank) ||
      sourceRank < 1
    ) {
      throw new Error(`Invalid Arena leaderboard row in ${config}`);
    }
    const metric =
      rating !== undefined ? 'Arena Score' : index !== undefined ? 'Agent Index Score' : 'IPS score';
    const ciLow =
      rating !== undefined
        ? row.rating_lower
        : index !== undefined
          ? row.index_score_ci_lower
          : row.score_ci_lower;
    const ciHigh =
      rating !== undefined
        ? row.rating_upper
        : index !== undefined
          ? row.index_score_ci_upper
          : row.score_ci_upper;
    scores.push({
      benchmark,
      model,
      value,
      metric,
      unit: 'points',
      url: `${datasetUrl}/viewer/${encodeURIComponent(config)}/latest`,
      version: date,
      protocol: `Arena ${config} / ${category} / ${date}`,
      kind: 'preference',
      comparable: true,
      lower: false,
      organization: asText(row.organization),
      reported: date,
      sourceRank,
      notes: note([
        ['CI lower', ciLow],
        ['CI upper', ciHigh],
        ['Votes', row.vote_count],
        ['Sessions', row.session_count],
        ['Observations', row.observation_count],
        ['Raw signal score', row.raw_score],
        ['Raw signal CI lower', row.raw_score_ci_lower],
        ['Raw signal CI upper', row.raw_score_ci_upper],
        ['Model license', row.license],
      ]),
    });
  }
  return scores;
}

async function collectArena(): Promise<Batch> {
  const info = await getJSON<DatasetInfo>(apiUrl, { maxBytes: 1_500_000 });
  if (info.cardData?.license !== 'cc-by-4.0')
    throw new Error('Arena dataset license is no longer CC BY 4.0; review required');
  if (!/^[a-f0-9]{40}$/i.test(info.sha)) throw new Error('Missing Arena revision');
  const expected = new Map(
    info.cardData.dataset_info?.map((config) => [
      config.config_name,
      config.splits.find((split) => split.name === 'latest')?.num_examples,
    ]),
  );
  const configs = info.cardData.configs?.map((config) => config.config_name) ?? [];
  const latest = info.siblings
    .map((file) => file.rfilename)
    .filter((path) => /^[a-z0-9_]+\/latest-\d+-of-\d+\.parquet$/.test(path));
  if (!configs.length || latest.length === 0) throw new Error('Arena latest split unavailable');

  const benchmarks: Bench[] = [];
  const scores: Score[] = [];
  for (const config of configs) {
    const paths = latest.filter((path) => path.startsWith(`${config}/`)).sort();
    if (!paths.length || !expected.get(config))
      throw new Error(`Arena latest split missing or empty: ${config}`);
    const start = scores.length;
    for (const path of paths) {
      const data = await bytes(`${datasetUrl}/resolve/${info.sha}/${path}`, {
        maxBytes: 15_000_000,
        ttl: 365 * 86400,
      });
      scores.push(...arenaScores(config, await parquetRows(data, 100_000)));
    }
    if (scores.length - start !== expected.get(config))
      throw new Error(`Arena latest row count mismatch: ${config}`);
    if (scores.length > 100_000) throw new Error('Arena latest split exceeds configured row limit');
    benchmarks.push(benchmarkFor(config));
  }
  return { benchmarks, scores, version: info.sha };
}

export const arena: Source = {
  id: 'arena',
  name: 'Arena Leaderboard Dataset',
  url: datasetUrl,
  author: 'Arena Intelligence Inc.',
  license: ccBy4,
  terms: ccBy4Url,
  policy: 'open',
  notice:
    'Arena Leaderboard Dataset © Arena Intelligence Inc., CC BY 4.0. Source: https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset. Adaptation: selected latest aggregate scores, grouped by official configuration and leaderboard category; original rank and confidence bounds retained. Model licenses describe models independently.',
  description:
    'Latest published aggregate leaderboards from every Arena configuration. Preference scores, agent index scores and IPS are kept separate.',
  collect: collectArena,
};
