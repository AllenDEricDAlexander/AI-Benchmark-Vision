import { createHash } from 'node:crypto';
import type { Batch, Bench, Score, Source } from '../contract';
import { getJSON } from '../http';
import { array, finish, githubFile, isoDate, joined, metric, object, rawGithub, req, str } from './helpers';

const repo = 'LiveCodeBench/livecodebench.github.io';
const benchmark: Bench = {
  id: 'livecodebench',
  name: 'LiveCodeBench',
  domain: 'coding',
  url: 'https://livecodebench.github.io/leaderboard.html',
};
const modes = ['generation', 'execution', 'repair', 'testgen'] as const;
type Mode = (typeof modes)[number];
type Group = { sum: number; units: string[]; dates: string[] };

export function parseLiveCodeBench(input: unknown, mode: Mode): Score[] {
  const data = object(input, 'LiveCodeBench data');
  const url = githubFile(repo, 'main', `src/mocks/performances_${mode}.json`);
  const groups = new Map<string, Map<string, Group>>();
  const modelNames = new Map<string, string>();
  for (const item of array(data.models, 'LiveCodeBench models')) {
    const model = object(item, 'model');
    modelNames.set(req(model.model_repr, 'display model'), req(model.model_name, 'model name'));
  }
  const keys = mode === 'execution' ? ['Pass@1', 'Pass@1-COT'] : ['pass@1'];
  for (const item of array(data.performances, 'LiveCodeBench performance records')) {
    const row = object(item, 'performance score');
    const model = req(row.model, 'model');
    const timestamp = typeof row.date === 'number' ? new Date(row.date) : null;
    const date =
      timestamp && Number.isFinite(timestamp.getTime())
        ? isoDate(timestamp.toISOString().slice(0, 10))
        : undefined;
    if (!date || (typeof row.question_id !== 'string' && typeof row.question_id !== 'number'))
      throw new Error('Missing LiveCodeBench item identity or timestamp');
    const unit = JSON.stringify([row.question_id, row.platform ?? '', row.sample_id ?? '', date]);
    if (!groups.has(model)) groups.set(model, new Map());
    const group = groups.get(model)!;
    for (const key of keys) {
      // The website uses -1 for models without CoT execution results.
      if (key === 'Pass@1-COT' && row[key] === -1) continue;
      const value = metric(row[key], `${mode} ${key}`);
      if (!group.has(key)) group.set(key, { sum: 0, units: [], dates: [] });
      const metricGroup = group.get(key)!;
      metricGroup.sum += value;
      metricGroup.units.push(unit);
      metricGroup.dates.push(date);
    }
  }

  const scores: Score[] = [];
  for (const [display, byMetric] of groups) {
    for (const [key, group] of byMetric) {
      const dates = group.dates.sort();
      const signature = createHash('sha256')
        .update(JSON.stringify(group.units.sort()))
        .digest('hex')
        .slice(0, 16);
      const from = dates[0],
        to = dates[dates.length - 1];
      const count = group.units.length;
      const unique = new Set(group.units).size;
      const metricName = key.toLowerCase() === 'pass@1-cot' ? 'Pass@1 (CoT)' : 'Pass@1';
      scores.push({
        benchmark: benchmark.id,
        model: display,
        version: `${mode} · ${from} to ${to}`,
        metric: metricName,
        value: Number((group.sum / count).toFixed(6)),
        unit: '%',
        url,
        protocol: `LiveCodeBench ${mode} · Arithmetic mean across ${count} published score rows · Question-release dates ${from} to ${to} · Item multiset SHA ${signature}`,
        comparable: count === unique,
        kind: 'official',
        notes: joined([
          modelNames.has(display) && `Upstream model ID: ${modelNames.get(display)}`,
          `${count} score rows, ${unique} distinct item identifiers. Aggregate calculated from the published website records. Source reports question dates, not evaluation dates.`,
          count !== unique &&
            'Repeated item identifiers are preserved as numerical samples; their individual sample keys are unspecified.',
        ]),
      });
    }
  }
  if (!scores.length) throw new Error('LiveCodeBench has no score rows');
  return scores;
}

async function collectLiveCodeBench(): Promise<Batch> {
  const scores: Score[] = [];
  for (const mode of modes) {
    const data = await getJSON(rawGithub(repo, 'main', `src/mocks/performances_${mode}.json`), {
      maxBytes: 32 * 1024 * 1024,
    });
    scores.push(...parseLiveCodeBench(data, mode));
  }
  return finish([benchmark], scores);
}

export const livecodebench: Source = {
  id: 'livecodebench_official',
  name: 'LiveCodeBench',
  url: benchmark.url!,
  author: 'LiveCodeBench project contributors',
  license: 'CC BY-SA 4.0 (website declaration)',
  terms: `https://github.com/${repo}#website-license`,
  policy: 'local',
  description:
    '读取官方站点的四类场景数值记录并计算模型级聚合。按场景、指标、题目发布区间和完整记录集合区分。网站声明 CC BY-SA，成果再分发布许可范围待核对。',
  collect: collectLiveCodeBench,
};
