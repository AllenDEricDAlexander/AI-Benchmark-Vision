import { parquetMetadata, parquetReadObjects, rowIndex } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import type { Batch, Score, Source } from '../contract';
import { bytes, getJSON } from '../http';
import { arenaScores } from './arena';
import { asDate, asNumber, asText, ccBy4, ccBy4Url, parquetRows, type Row } from './common';

const dataset = 'https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset';
const api = 'https://huggingface.co/api/datasets/lmarena-ai/leaderboard-dataset';
const fullViewer = `${dataset}/viewer/text/full`;
type HistoricalRow = Row & { sourceRow?: number };
type DatasetInfo = {
  sha: string;
  siblings: Array<{ rfilename: string }>;
  cardData?: {
    license?: string;
    dataset_info?: Array<{ config_name: string; splits: Array<{ name: string; num_examples: number }> }>;
  };
};
type Month = { month: string; date: string; rows: HistoricalRow[] };

function publishedDate(row: Row): string {
  const date = asDate(row.leaderboard_publish_date);
  const instant = date ? Date.parse(date + 'T00:00:00Z') : NaN;
  if (!date || !Number.isFinite(instant) || new Date(instant).toISOString().slice(0, 10) !== date) {
    throw new Error('Missing or invalid Arena publication date');
  }
  return date;
}

function calendarMonths(from: string, through: string): string[] {
  const result: string[] = [];
  const cursor = new Date(from + '-01T00:00:00Z');
  while (cursor.toISOString().slice(0, 7) <= through) {
    result.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }
  return result;
}

export function monthlyOverall(rows: Iterable<HistoricalRow>, latestDate: string, currentMonth: string) {
  // Stop at the first day of the latest published month or the current
  // UTC calendar month, whichever is earlier. The latest adapter already
  // supplies the most recent (potentially incomplete) month.
  const cutoff = [latestDate.slice(0, 7), currentMonth].sort()[0];
  const selected = new Map<string, Month>();
  let seen = 0;
  for (const row of rows) {
    if (row.category !== 'overall') continue;
    seen++;
    const date = publishedDate(row);
    if (date > latestDate) throw new Error(`Arena full contains publication beyond latest: ${date}`);
    const month = date.slice(0, 7);
    if (month >= cutoff) continue;
    const previous = selected.get(month);
    if (!previous || date > previous.date) {
      selected.set(month, { month, date, rows: [row] });
    } else if (date === previous.date) {
      previous.rows.push(row);
    }
  }
  const months = [...selected.values()].sort((a, b) => a.month.localeCompare(b.month));
  if (!months.length) throw new Error('No completed Arena history months');
  const absent = calendarMonths(months[0].month, cutoff).filter((m) => m < cutoff && !selected.has(m));
  return { months, absent, cutoff, seen };
}

export function monthlyHistoryScores(months: Month[], revision: string): Score[] {
  const scores: Score[] = [];
  for (const { month, date, rows } of months) {
    const seenModels = new Set<string>();
    const entries = rows.map((row, index) => {
      if (
        row.category !== 'overall' ||
        publishedDate(row) !== date ||
        !asText(row.model_name) ||
        asNumber(row.rating) === undefined
      ) {
        throw new Error(`Incomplete or mixed Arena history snapshot: ${month}`);
      }
      const name = asText(row.model_name)!;
      if (seenModels.has(name)) throw new Error(`Duplicate model name in Arena ${date}: ${name}`);
      seenModels.add(name);
      return { row, index };
    });
    // Retain the complete selected publication, with upstream rank. Numeric
    // ranks are validated by arenaScores, and no absent model is imputed.
    entries.sort(
      (a, b) => (asNumber(a.row.rank) ?? Infinity) - (asNumber(b.row.rank) ?? Infinity) || a.index - b.index,
    );
    const normalized = arenaScores(
      'text',
      entries.map(({ row }) => row),
    );
    for (const [index, score] of normalized.entries()) {
      const upstreamRow = entries[index].row.sourceRow;
      scores.push({
        ...score,
        url: Number.isSafeInteger(upstreamRow) ? `${fullViewer}?row=${upstreamRow}` : fullViewer,
        notes: [score.notes, `Monthly snapshot: ${month}; raw text ranking; archive revision: ${revision}`]
          .filter(Boolean)
          .join(' | '),
      });
    }
  }
  return scores;
}

async function readFullOverall(data: Buffer, count: number, offset: number) {
  const metadata = parquetMetadata(data);
  const total = Number(metadata.num_rows);
  if (!Number.isSafeInteger(total) || total < 1 || total > count) {
    throw new Error(`Unexpected Arena full parquet row count: ${total}`);
  }
  const file = {
    byteLength: data.byteLength,
    slice(start: number, end?: number) {
      return Uint8Array.from(data.subarray(start, end)).buffer;
    },
  };
  const columns = [
    'model_name',
    'organization',
    'license',
    'rating',
    'rating_lower',
    'rating_upper',
    'vote_count',
    'rank',
    'category',
    'leaderboard_publish_date',
  ];
  const rows: HistoricalRow[] = [];
  const groupTotal = metadata.row_groups.reduce((sum, group) => sum + Number(group.num_rows), 0);
  if (groupTotal !== total) throw new Error('Arena parquet row group count mismatch');
  for (let rowStart = 0; rowStart < total; rowStart += 50000) {
    const rowEnd = Math.min(rowStart + 50000, total);
    const matching = await parquetReadObjects({
      file,
      metadata,
      compressors,
      rowStart,
      rowEnd,
      columns,
      filter: { category: { $eq: 'overall' } },
      includeRowIndex: true,
    });
    for (const row of matching) {
      const sourceRow = row[rowIndex];
      if (!Number.isSafeInteger(sourceRow)) throw new Error('Arena parquet row index missing');
      rows.push({ ...row, sourceRow: offset + sourceRow! });
    }
  }
  return { total, rows };
}

async function collectHistory(): Promise<Batch> {
  const info = await getJSON<DatasetInfo>(api, { maxBytes: 1_500_000 });
  if (info.cardData?.license !== 'cc-by-4.0')
    throw new Error('Arena dataset license changed; review required');
  if (!/^[a-f0-9]{40}$/i.test(info.sha)) throw new Error('Missing Arena revision');
  const splitInfo = info.cardData.dataset_info?.find((config) => config.config_name === 'text')?.splits;
  const fullCount = splitInfo?.find((split) => split.name === 'full')?.num_examples;
  const latestCount = splitInfo?.find((split) => split.name === 'latest')?.num_examples;
  if (!fullCount || !latestCount) throw new Error('Arena text split metadata missing');

  const paths = info.siblings.map(({ rfilename }) => rfilename);
  const fullPaths = paths.filter((path) => /^text\/full-\d+-of-\d+\.parquet$/.test(path)).sort();
  const latestPaths = paths.filter((path) => /^text\/latest-\d+-of-\d+\.parquet$/.test(path)).sort();
  if (!fullPaths.length || !latestPaths.length) throw new Error('Arena text parquet split missing');

  const fullRows: HistoricalRow[] = [];
  let fullTotal = 0;
  for (const path of fullPaths) {
    const file = await bytes(`${dataset}/resolve/${info.sha}/${path}`, {
      maxBytes: 150 * 1024 * 1024,
      timeout: 150000,
      ttl: 365 * 86400,
    });
    const { total, rows } = await readFullOverall(file, fullCount, fullTotal);
    fullTotal += total;
    fullRows.push(...rows);
  }
  if (fullTotal !== fullCount)
    throw new Error(`Arena full split row count mismatch: ${fullTotal}/${fullCount}`);

  const latestDates = new Set<string>();
  let latestTotal = 0;
  let latestOverall = 0;
  for (const path of latestPaths) {
    const file = await bytes(`${dataset}/resolve/${info.sha}/${path}`, {
      maxBytes: 15_000_000,
      ttl: 365 * 86400,
    });
    const rows = await parquetRows(file, 100_000);
    latestTotal += rows.length;
    for (const row of rows) {
      if (row.category === 'overall') {
        latestOverall++;
        latestDates.add(publishedDate(row));
      }
    }
  }
  if (latestTotal !== latestCount || latestDates.size !== 1)
    throw new Error('Arena latest split count or overall date mismatch');
  const latestDate = [...latestDates][0];
  const latestFull = fullRows.filter((row) => publishedDate(row) === latestDate).length;
  if (latestFull !== latestOverall)
    throw new Error(`Arena full/latest overall count mismatch: ${latestFull}/${latestOverall}`);

  const history = monthlyOverall(fullRows, latestDate, new Date().toISOString().slice(0, 7));
  const scores = monthlyHistoryScores(history.months, info.sha);
  const warnings = [
    `完整月度快照 ${history.months.length} 期（${history.months[0].date} 至 ${history.months[history.months.length - 1].date}），每月选该月最后一次发布的 raw text / overall 榜单，排除 ${history.cutoff} 月及以后；原始来源最新总体榜 ${latestDate}。`,
    '分数为 Arena 用户偏好估计，会受到参与模型、投票构成、评分方法变化影响。2024-01-09 从 Elo 切换为 Bradley–Terry，2025-05-16 调整 style-control 默认榜及偏移，2025-07-23 引入频率重加权。历史分数趋势宜视为各期榜单原值，而非固定评测集的能力增幅。不同日期独立排名。',
  ];
  if (history.absent.length)
    warnings.push(`没有发布 overall 榜单的月份：${history.absent.join('、')}，缺口保留。`);
  const unknownOrganizations = scores.filter((score) => !score.organization).length;
  if (unknownOrganizations)
    warnings.push(`源站有 ${unknownOrganizations} 条历史记录未提供机构字段，保留空值，不推断归属。`);
  return {
    benchmarks: [
      {
        id: 'chatbot_arena',
        name: 'Chatbot Arena',
        domain: 'human_preference',
        url: dataset,
        description: 'Arena raw text overall historical monthly snapshots',
      },
    ],
    scores,
    version: info.sha,
    warnings,
  };
}

export const arenaHistory: Source = {
  id: 'arena_history',
  name: 'Arena Text — Monthly History',
  url: fullViewer,
  author: 'Arena Intelligence Inc.',
  license: ccBy4,
  terms: ccBy4Url,
  policy: 'open',
  description:
    'Official raw text overall leaderboard history. Last published snapshot per completed month, excluding the latest month; original model ratings and ranks maintained.',
  notice:
    'Arena Leaderboard Dataset © Arena Intelligence Inc., CC BY 4.0. Source: https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset. Adaptation: raw text overall, last publication per completed month, preserving source scores, source ranks, organizations, publication dates and confidence bounds. Source methodology: https://arena.ai/blog/leaderboard-changelog/.',
  collect: collectHistory,
};
