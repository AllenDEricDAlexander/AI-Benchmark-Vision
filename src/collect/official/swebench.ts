import type { Batch, Bench, Score, Source } from '../contract';
import { getJSON } from '../http';
import { array, finish, githubFile, isoDate, joined, metric, object, rawGithub, req, str } from './helpers';

const repo = 'SWE-bench/swe-bench.github.io';
const file = 'data/leaderboards.json';
const url = githubFile(repo, 'master', file);
const boards: Record<string, Bench> = {
  Verified: {
    id: 'swe_bench_verified',
    name: 'SWE-bench Verified',
    domain: 'coding_agent',
    url: 'https://www.swebench.com/verified',
  },
  Lite: {
    id: 'swe_bench_lite',
    name: 'SWE-bench Lite',
    domain: 'coding_agent',
    url: 'https://www.swebench.com/lite',
  },
  Test: {
    id: 'swe_bench_test',
    name: 'SWE-bench Test',
    domain: 'coding_agent',
    url: 'https://www.swebench.com/test',
  },
  Multilingual: {
    id: 'swe_bench_multilingual',
    name: 'SWE-bench Multilingual',
    domain: 'coding_agent',
    url: 'https://www.swebench.com/multilingual',
  },
  Multimodal: {
    id: 'swe_bench_multimodal',
    name: 'SWE-bench Multimodal',
    domain: 'coding_agent',
    url: 'https://www.swebench.com/multimodal',
  },
};

export function parseSweBench(input: unknown): Batch {
  const scores: Score[] = [];
  const benchmarks: Bench[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const data of array(object(input, 'SWE-bench').leaderboards, 'leaderboards')) {
    const board = object(data, 'leaderboard');
    const label = req(board.name, 'board name');
    const benchmark = boards[label];
    if (!benchmark) {
      warnings.push(`Unsupported new SWE-bench board: ${label}`);
      continue;
    }
    if (seen.has(label)) throw new Error(`Duplicate SWE-bench leaderboard ${label}`);
    seen.add(label);
    benchmarks.push(benchmark);
    for (const item of array(board.results, `${label} results`)) {
      const row = object(item, `${label} submission`);
      const name = req(row.name, 'submission name');
      const tags = Array.isArray(row.tags)
        ? row.tags.map(str).filter((tag): tag is string => Boolean(tag))
        : [];
      const exactModelIds = tags.filter((tag) => tag.startsWith('Model: ')).map((tag) => tag.slice(7));
      const exactModel = exactModelIds.length === 1 ? exactModelIds[0] : undefined;
      const model =
        exactModel ??
        (exactModelIds.length > 1 ? exactModelIds.join(' + ') : (str(row.model_display) ?? name));
      const agent = str(row.agent);
      const agentVersion = str(row['mini-swe-agent_version']);
      const attempts = tags
        .find((tag) => tag.startsWith('System: Attempts - '))
        ?.replace('System: Attempts - ', '');
      const effort = str(row.reasoning_effort);
      const protocol = joined([
        `SWE-bench ${label}`,
        `Agent ${agent ?? 'unspecified'}`,
        `Agent version ${agentVersion ?? 'unspecified'}`,
        `Attempts ${attempts ?? 'unspecified'}`,
        `Reasoning ${effort ?? 'unspecified'}`,
      ]);
      const verified = typeof row.checked === 'boolean' ? row.checked : undefined;
      scores.push({
        benchmark: benchmark.id,
        model,
        organization: str(row.model_org),
        version: label,
        metric: 'Resolved',
        value: metric(row.resolved, `${label} ${name} resolved`),
        unit: '%',
        reported: isoDate(row.date),
        url: benchmark.url ?? url,
        protocol,
        comparable: Boolean(exactModel && agent && agentVersion && attempts === '1' && effort && verified),
        verified,
        sourceRank: undefined,
        kind: 'official',
        notes: joined([
          name,
          str(row.folder) && `Submission ${row.folder}`,
          str(row.agent_org) && `Agent provider ${row.agent_org}`,
          str(row.warning) && `Source warning: ${row.warning}`,
          verified === false && 'Submission has not been checked by the source.',
          `Data: ${url}`,
        ]),
      });
    }
  }
  return finish(benchmarks, scores, warnings);
}

export const swebench: Source = {
  id: 'swebench_official',
  name: 'SWE-bench Official',
  url,
  author: 'SWE-bench project contributors',
  license: 'CC BY-NC 4.0 (website repository)',
  terms: githubFile(repo, 'master', 'LICENSE'),
  policy: 'local',
  description:
    '官方 Verified、Lite、Multilingual、Multimodal、Test 成绩。保留 Agent、尝试次数和检查状态。站点含非商业许可，通用下载包暂不收录。',
  collect: async () =>
    parseSweBench(await getJSON(rawGithub(repo, 'master', file), { maxBytes: 24 * 1024 * 1024 })),
};
