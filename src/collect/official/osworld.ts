import XLSX from 'xlsx';
import type { Batch, Bench, Score, Source } from '../contract';
import { bytes, getJSON } from '../http';
import {
  array,
  finish,
  githubFile,
  isoDate,
  joined,
  metric,
  object,
  optionalMetric,
  positiveInt,
  rawGithub,
  req,
  sourceUrl,
  str,
} from './helpers';

const repo = 'OS-World/OS-World.github.io';
const oldBoard: Bench = {
  id: 'osworld',
  name: 'OSWorld',
  domain: 'computer_use',
  url: 'https://osworld-v1.xlang.ai/',
};
const newBoard: Bench = {
  id: 'osworld_v2',
  name: 'OSWorld 2.0',
  domain: 'computer_use',
  url: 'https://osworld-v2.xlang.ai/',
};
const oldFiles = {
  verified: 'static/data/osworld_verified_results.xlsx',
  reported: 'static/data/self_reported_results.xlsx',
};
const v2URL = 'https://osworld-v2.xlang.ai/static/data/leaderboard/official-results.json';

function dateFromCell(value: unknown): string | undefined {
  if (typeof value === 'number') {
    const date = XLSX.SSF.parse_date_code(value);
    if (date)
      return isoDate(`${date.y}-${String(date.m).padStart(2, '0')}-${String(date.d).padStart(2, '0')}`);
  }
  const date = isoDate(value);
  if (date) return date;
  const text = str(value);
  if (!text || !/^[A-Za-z]{3,9}\s+\d{1,2},\s+\d{4}$/.test(text)) return undefined;
  const parsed = new Date(text + ' UTC');
  if (Number.isNaN(parsed.getTime())) return undefined;
  return parsed.toISOString().slice(0, 10);
}

export function parseOSWorldWorkbook(input: Buffer, verified: boolean): Score[] {
  const book = XLSX.read(input, { type: 'buffer' });
  const source = githubFile(repo, 'main', oldFiles[verified ? 'verified' : 'reported']);
  const scores: Score[] = [];
  for (const sheet of book.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets[sheet], { raw: true });
    for (const row of rows) {
      const model = str(row.Model);
      if (!model) continue;
      const key = verified ? 'Success rate' : 'Score';
      if (row[key] === '🚧') continue; // Source marks an unfinished evaluation.
      const approximate = !verified && str(row[key])?.match(/^~\s*(\d+(?:\.\d+)?)$/);
      const value = optionalMetric(approximate ? approximate[1] : row[key], key);
      if (value === undefined) {
        // Header notes or incompletely submitted records cannot be observations.
        continue;
      }
      const identity = str(row.PaperAuthors);
      const details = str(row.Details);
      const total = str(row['Success/Total']);
      const taskCount = total?.match(/\/(\d+)$/)?.[1];
      const steps = typeof row['Max steps'] === 'number' ? String(row['Max steps']) : str(row['Max steps']);
      const a11y = str(row['Additional a11y tree used']);
      const coding = str(row['Additional coding-based action']);
      const rollout = str(row['Multiple rollout']);
      const approach = str(row['Approach type']);
      const protocol = verified
        ? joined([
            'OSWorld-Verified',
            `${taskCount ?? 'Unknown'} tasks`,
            `Max steps ${steps ?? 'unspecified'}`,
            `a11y tree ${a11y ?? 'unspecified'}`,
            `coding action ${coding ?? 'unspecified'}`,
            `multiple rollout ${rollout ?? 'unspecified'}`,
            `approach ${approach ?? 'unspecified'}`,
          ])
        : `OSWorld self-reported · ${sheet} · ${details ?? 'Protocol unspecified'}`;
      scores.push({
        benchmark: oldBoard.id,
        model,
        version: verified ? 'Verified' : 'Self-reported (mixed versions)',
        organization: str(row.Institution),
        value,
        metric: approximate ? 'Success rate (approximate)' : 'Success rate',
        unit: '%',
        reported: dateFromCell(row.Date),
        url: sourceUrl(row.PaperLink, source),
        protocol,
        comparable: Boolean(verified && taskCount && steps && a11y && coding && rollout && approach),
        // Verified here is a benchmark/subset name. Verification of a result is a separate field.
        kind: verified ? 'official' : 'lab',
        verified: verified ? undefined : false,
        notes: joined([
          identity,
          details,
          Boolean(approximate) && `Approximate source value ${row[key]}`,
          total && `Success/total ${total}`,
          str(row.Date) && `Source time ${row.Date}`,
          `Workbook ${source}`,
        ]),
      });
    }
  }
  if (!scores.length) throw new Error('OSWorld workbook contains no numeric success rates');
  return scores;
}

export function parseOSWorldV2(input: unknown): Batch {
  const data = object(input, 'OSWorld v2 results');
  const scores: Score[] = [];
  for (const item of array(data.results, 'OSWorld v2 results')) {
    const row = object(item, 'OSWorld v2 run');
    const model = req(row.model, 'model');
    const budget = positiveInt(row.stepBudget, 'step budget');
    const version = req(
      row.releaseVersion ?? data.defaultResultReleaseVersion ?? data.taskVersion,
      'dataset release',
    );
    const scope = req(row.datasetScope ?? data.defaultResultDatasetScope, 'dataset scope');
    const reasoning = str(row.reasoning);
    const tools = str(row.toolSetting);
    const type = str(row.modelType);
    const agent = str(row.agentName);
    const runCount = typeof row.runCount === 'number' ? String(row.runCount) : str(row.runCount);
    const threshold =
      typeof row.binarySuccessThreshold === 'number' ? String(row.binarySuccessThreshold) : undefined;
    const taskCount = typeof row.taskCount === 'number' ? String(row.taskCount) : undefined;
    const protocol = joined([
      `OSWorld 2.0 · ${version} · ${scope}`,
      `${budget} steps`,
      `Model type ${type ?? 'unspecified'}`,
      `Tool setting ${tools ?? 'unspecified'}`,
      `Reasoning ${reasoning ?? 'unspecified'}`,
      taskCount && `${taskCount} tasks`,
      agent && `Agent ${agent}`,
      runCount && `Runs ${runCount}`,
      threshold && `Binary threshold ${threshold}`,
    ]);
    const official = row.official === true;
    const organization = str(row.company);
    const common = {
      benchmark: newBoard.id,
      model,
      organization,
      version,
      unit: '%',
      url: sourceUrl(row.reproductionUrl, v2URL),
      protocol,
      comparable: Boolean(official && tools && reasoning && type),
      kind: official ? ('official' as const) : ('lab' as const),
      verified: official ? undefined : false,
      notes: joined([
        agent,
        !official && 'Submitted score without an official-run flag.',
        str(row.basePlannerModel) && `Planner ${row.basePlannerModel}`,
        `Published dataset: ${v2URL}`,
      ]),
    };
    const binary = optionalMetric(row.binaryAccuracy, 'binaryAccuracy');
    const partial = optionalMetric(row.partialScore, 'partialScore');
    if (binary !== undefined) scores.push({ ...common, metric: 'Binary accuracy', value: binary });
    if (partial !== undefined) scores.push({ ...common, metric: 'Partial score', value: partial });
    if (binary === undefined && partial === undefined)
      throw new Error(`Missing OSWorld v2 score for ${model}`);
  }
  return finish([newBoard], scores);
}

export const osworld: Source = {
  id: 'osworld_official',
  name: 'OSWorld 1.x',
  url: oldBoard.url!,
  author: 'OSWorld research team (XLANG Lab)',
  license: 'CC BY-SA 4.0 (website declaration)',
  terms: `https://github.com/${repo}#website-license`,
  policy: 'local',
  description: 'OSWorld Verified 官方工作簿及自行报告的成绩。区分任务数、步骤限制、无障碍树和多轮运行。',
  collect: async () => {
    const scores = parseOSWorldWorkbook(
      await bytes(rawGithub(repo, 'main', oldFiles.verified), { maxBytes: 2 * 1024 * 1024 }),
      true,
    );
    scores.push(
      ...parseOSWorldWorkbook(
        await bytes(rawGithub(repo, 'main', oldFiles.reported), { maxBytes: 2 * 1024 * 1024 }),
        false,
      ),
    );
    return finish([oldBoard], scores);
  },
};

export const osworldV2: Source = {
  id: 'osworld_v2_official',
  name: 'OSWorld 2.0',
  url: newBoard.url!,
  author: 'OSWorld 2.0 research team (XLANG Lab)',
  license: 'Public leaderboard; result redistribution terms unconfirmed',
  terms: 'https://github.com/xlang-ai/OSWorld-V2',
  policy: 'local',
  description: '官网公开榜单 JSON。按 release、任务子集、步骤预算、工具、Agent、模型和指标分组。',
  collect: async () => parseOSWorldV2(await getJSON(v2URL, { maxBytes: 2 * 1024 * 1024 })),
};
