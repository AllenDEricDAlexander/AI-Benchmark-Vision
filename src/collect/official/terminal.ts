import type { Batch, Bench, Score, Source } from '../contract';
import { getJSON } from '../http';
import {
  finish,
  isoDate,
  joined,
  metric,
  object,
  optionalMetric,
  positiveInt,
  req,
  sourceUrl,
  str,
} from './helpers';

const api = 'https://api.harborframework.com/functions/v1/leaderboard-read';
const benchmark: Bench = {
  id: 'terminal_bench',
  name: 'Terminal-Bench',
  domain: 'agent',
  url: 'https://www.tbench.ai/',
};
type Board = { package: string; name: string; title: string; url: string; version: string };

const boardDefs: Board[] = [
  {
    package: 'terminal-bench/terminal-bench-2',
    name: '2-0',
    title: 'Terminal-Bench 2.0',
    url: 'https://www.tbench.ai/?version=2.0',
    version: '2.0',
  },
  {
    package: 'terminal-bench/terminal-bench-2-1',
    name: 'main',
    title: 'Terminal-Bench 2.1',
    url: 'https://www.tbench.ai/leaderboard/terminal-bench/2.1',
    version: '2.1',
  },
  {
    package: 'terminal-bench/terminal-bench',
    name: '3-0-0',
    title: 'Terminal-Bench 3.0',
    url: 'https://www.tbench.ai/?version=3.0',
    version: '3.0',
  },
  {
    package: 'terminal-bench/terminal-bench',
    name: '4-0-0',
    title: 'Terminal-Bench 4.0',
    url: 'https://hub.harborframework.com/datasets/terminal-bench/terminal-bench/latest?tab=leaderboard&leaderboard=4-0-0',
    version: '4.0',
  },
  {
    package: 'terminal-bench/terminal-bench',
    name: '4-1-0',
    title: 'Terminal-Bench 4.1',
    url: 'https://www.tbench.ai/',
    version: '4.1',
  },
];

function label(value: unknown): string | undefined {
  return (
    str(value) ??
    (value && typeof value === 'object' ? str((value as Record<string, unknown>).label) : undefined)
  );
}

function link(value: unknown, fallback: string): string {
  return sourceUrl(
    value && typeof value === 'object' ? (value as Record<string, unknown>).url : value,
    fallback,
  );
}

export function parseTerminalPage(
  input: unknown,
  board: Board,
): { scores: Score[]; page: number; pages: number; total: number; rows: number } {
  const data = object(input, 'Harbor leaderboard response');
  const def = object(data.leaderboard, 'Harbor leaderboard');
  if (def.package !== board.package || def.name !== board.name || def.title !== board.title)
    throw new Error(`Unexpected Harbor leaderboard ${def.title}`);
  const pageInfo = object(data.pagination, 'pagination');
  const page = positiveInt(pageInfo.page, 'page');
  const pages = positiveInt(pageInfo.total_pages, 'total pages');
  const total = positiveInt(pageInfo.total, 'total rows');
  if (!Array.isArray(data.rows) || !data.rows.length) throw new Error('Harbor leaderboard has no rows');

  const scores: Score[] = [];
  for (const value of data.rows) {
    const row = object(value, 'Harbor result');
    const metadata = object(row.metadata, 'metadata');
    const metrics = object(row.metrics, 'metrics');
    if (row.status !== 'display') continue;
    const model = req(label(metadata.model_display), 'model');
    const agent = label(metadata.agent_display);
    const agentVersion = str(metadata.agent_version);
    const integration = str(metadata.integration_method);
    const reason = str(metadata.reasoning_effort);
    const trials = metrics.n_trials == null ? undefined : positiveInt(metrics.n_trials, 'number of trials');
    const sourceRank = positiveInt(row.rank, 'source rank');
    const accuracy = metric(metrics.accuracy, 'accuracy');
    const router = metadata.is_router === true;
    const common = {
      benchmark: benchmark.id,
      model,
      organization: label(metadata.model_org),
      version: board.version,
      url: link(metadata.pr_url ?? metadata.source_url, board.url),
      protocol: joined([
        board.title,
        `Agent ${agent ?? 'unspecified'}`,
        agentVersion && `Agent version ${agentVersion}`,
        integration && `Integration ${integration}`,
        `Reasoning ${reason ?? 'unspecified'}`,
        `Trials ${trials ?? 'unspecified'}`,
        router && 'Router configuration',
      ]),
      comparable: Boolean(agent && reason && trials),
      reported: isoDate(metadata.date),
      kind: 'official' as const,
      verified: typeof metadata.verified === 'boolean' ? metadata.verified : undefined,
      notes: joined([
        `Leaderboard source ${board.url}`,
        str(row.id) && `Submission ${row.id}`,
        label(metadata.agent_org) && `Agent provider ${label(metadata.agent_org)}`,
        Array.isArray(metadata.model_names) &&
          `Upstream model IDs: ${metadata.model_names.map(str).filter(Boolean).join(' + ')}`,
      ]),
    };
    scores.push({
      ...common,
      value: accuracy,
      metric: 'Resolution rate',
      unit: '%',
      sourceRank,
      notes: joined([
        common.notes,
        typeof metrics.accuracy_ci95_half_width === 'number' &&
          `95% CI ±${metrics.accuracy_ci95_half_width} percentage points`,
      ]),
    });
    for (const n of [2, 3, 4, 5]) {
      const rate = optionalMetric(metrics[`pass_at_${n}`], `pass_at_${n}`, 1);
      if (rate !== undefined)
        scores.push({ ...common, value: Number((rate * 100).toFixed(6)), metric: `Pass@${n}`, unit: '%' });
    }
  }
  return { scores, page, pages, total, rows: data.rows.length };
}

function terminalSource(board: Board): Source {
  return {
    id: `harbor_terminal_${board.version.replace('.', '_')}`,
    name: board.title,
    url: board.url,
    author: 'Terminal-Bench / Harbor maintainers (Stanford, Laude Institute)',
    license: 'Public leaderboard display permitted; bulk data export terms unconfirmed',
    terms:
      'https://docs.harborframework.com/harbor-hub/leaderboards#display-a-leaderboard-on-your-own-website',
    policy: 'local',
    description:
      'Harbor 官方公开读取 API。采集 resolution rate、源站提供的 pass@2..5、公开 Agent、推理、试验次数和版本等，不下载轨迹或题库。',
    collect: async (): Promise<Batch> => {
      const scores: Score[] = [];
      let pages = 1;
      let total = 0;
      let rows = 0;
      for (let page = 1; page <= pages; page++) {
        const body = { package: board.package, name: board.name, page, page_size: 100 };
        const parsed = parseTerminalPage(await getJSON(api, { body, maxBytes: 8 * 1024 * 1024 }), board);
        if (parsed.page !== page || parsed.pages > 100) throw new Error('Unexpected Harbor pagination');
        if (page > 1 && (pages !== parsed.pages || total !== parsed.total))
          throw new Error('Harbor result set changed during pagination');
        pages = parsed.pages;
        total = parsed.total;
        rows += parsed.rows;
        scores.push(...parsed.scores);
      }
      if (rows !== total) throw new Error(`Incomplete Harbor pagination: ${rows} of ${total} rows`);
      return finish([benchmark], scores);
    },
  };
}

export const terminalSources = boardDefs.map(terminalSource);
