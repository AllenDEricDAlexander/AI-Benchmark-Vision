import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import type { Batch, Bench, Score, Source } from '../contract';
import { getText } from '../http';
import {
  array,
  finish,
  githubFile,
  isoDate,
  joined,
  object,
  optionalMetric,
  positiveInt,
  rawGithub,
  req,
  str,
} from './helpers';

const repo = 'Aider-AI/aider';
const base = 'aider/website/_data';
const configs: Record<string, Bench> = {
  edit: {
    id: 'aider_edit',
    name: 'Aider Edit',
    domain: 'coding',
    url: 'https://aider.chat/docs/leaderboards/edit.html',
  },
  polyglot: {
    id: 'aider_polyglot',
    name: 'Aider Polyglot',
    domain: 'coding',
    url: 'https://aider.chat/docs/leaderboards/',
  },
  refactor: {
    id: 'aider_refactor',
    name: 'Aider Refactor',
    domain: 'coding',
    url: 'https://aider.chat/docs/leaderboards/refactor.html',
  },
};
const aiderLicense = readFileSync(new URL('./licenses/aider.txt', import.meta.url), 'utf8');

export function parseAider(input: unknown, task: string): Score[] {
  const benchmark = configs[task];
  if (!benchmark) throw new Error(`Unsupported Aider task ${task}`);
  const file = githubFile(repo, 'main', `${base}/${task}_leaderboard.yml`);
  const scores: Score[] = [];
  for (const item of array(input, `Aider ${task} runs`)) {
    const row = object(item, 'Aider run');
    const model = req(row.model, 'model');
    const count = positiveInt(row.test_cases, 'test_cases');
    const run = req(row.dirname, 'dirname');
    const format = str(row.edit_format);
    const version = str(row.versions);
    const commit = str(row.commit_hash);
    for (const attempt of [1, 2]) {
      const value = optionalMetric(row[`pass_rate_${attempt}`], `pass_rate_${attempt}`);
      if (value === undefined) continue;
      scores.push({
        benchmark: benchmark.id,
        model,
        value,
        unit: '%',
        metric: attempt === 1 ? 'First attempt pass rate' : 'Cumulative two-attempt pass rate',
        version: `${task} · ${count} tasks`,
        reported: isoDate(row.date),
        url: benchmark.url ?? file,
        protocol: joined([
          `Aider ${task} ${count} tasks`,
          `Edit format ${format ?? 'unspecified'}`,
          `Aider build ${version ?? 'unspecified'}`,
          `Commit ${commit ?? 'unspecified'}`,
          `${attempt} attempt(s)`,
        ]),
        comparable: Boolean(format && version && commit && !commit.includes('dirty')),
        kind: 'official',
        notes: `Run ${run} · Data: ${file}`,
      });
    }
  }
  if (!scores.length) throw new Error('Aider run file has no pass rates');
  return scores;
}

async function collectAider(): Promise<Batch> {
  const scores: Score[] = [];
  for (const task of Object.keys(configs)) {
    const input = await getText(rawGithub(repo, 'main', `${base}/${task}_leaderboard.yml`), {
      maxBytes: 2 * 1024 * 1024,
    });
    scores.push(...parseAider(parse(input), task));
  }
  return finish(Object.values(configs), scores);
}

export const aider: Source = {
  id: 'aider_official',
  name: 'Aider Leaderboards',
  url: 'https://aider.chat/docs/leaderboards/',
  author: 'Aider contributors',
  license: 'Apache-2.0',
  terms: githubFile(repo, 'main', 'LICENSE.txt'),
  policy: 'open',
  notice: `Aider leaderboard result fields extracted from public YAML files in ${repo}. Model names, task counts, edit formats and per-attempt pass rates are retained. Run commands and unrelated fields are omitted. Attribution: Aider contributors.\n\n${aiderLicense}`,
  description: 'Aider Edit、Polyglot、Refactor 的官方 YAML。区分首次通过率和两轮累计通过率。',
  collect: collectAider,
};
