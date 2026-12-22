import { load } from 'cheerio';
import type { Source, Batch, Score, Bench } from './contract';
import { getText } from './http';

const host = 'https://llm-stats.com';
const idBySlug: Record<string, string> = {
  "humanity's-last-exam": 'hle',
  'swe-bench-verified': 'swe_bench_verified',
  'swe-bench-pro': 'swe_bench_pro',
  'swe-bench-multilingual': 'swe_bench_multilingual',
  'mmlu-pro': 'mmlu_pro',
  'mmmu-pro': 'mmmu_pro',
  'gpqa-diamond': 'gpqa_diamond',
  'terminal-bench': 'terminal_bench',
  'terminal-bench-science': 'terminal_bench_science',
  'livecodebench-pro': 'livecodebench_pro',
  'swe-bench-multimodal': 'swe_bench_multimodal',
  'mmlu-redux': 'mmlu_redux',
  'video-mme': 'video_mme',
  'arc-agi': 'arc_agi',
  'arc-agi-v2': 'arc_agi_2',
  'c-eval': 'c_eval',
  'math-500': 'math_500',
  'mcp-atlas': 'mcp_atlas',
};
const known = new Set(
  'mmlu mmmu gsm8k humaneval osworld livecodebench aime browsecomp ifeval mathvista simpleqa mbpp gdpval cmmlu scicode triviaqa mgsm ifbench livebench bbh toolathlon scicode deepswe drop video_mme terminal_bench'.split(
    ' ',
  ),
);
function llmId(slug: string) {
  return idBySlug[slug] ?? (known.has(slug) ? slug : 'llmstats_' + slug.replace(/[^a-z0-9.]+/g, '_'));
}
function domain(tags: string) {
  const t = tags.split(', ');
  return (
    [
      'agents',
      'code',
      'multimodal',
      'vision',
      'tool_calling',
      'math',
      'reasoning',
      'instruction_following',
      'knowledge',
      'language',
      'science',
      'general',
    ]
      .find((x) => t.includes(x))
      ?.replace('agents', 'agent')
      .replace('code', 'coding')
      .replace('tool_calling', 'tool_use') || 'uncategorized'
  );
}

export async function collectStats(): Promise<Batch> {
  const url = host + '/benchmarks/';
  const terms = load(await getText(host + '/legal/terms-of-service/'))('main').text();
  if (!terms.includes('republish') || !terms.includes('attribution'))
    throw new Error('LLM Stats 网页许可需重新核对');
  const first = await getText(url);
  const $ = load(first);
  const pages = [
    ...new Set(
      $('a')
        .toArray()
        .map((e) => $(e).attr('href'))
        .filter((x): x is string => !!x && /^\/benchmarks\?page=\d+$/.test(x)),
    ),
  ];
  const entries = new Map<string, Bench & { models: number; url: string }>();
  const scores: Score[] = [];
  const warnings: string[] = [];
  for (const page of [url, ...pages.map((x) => host + x)]) {
    const $ = load(page === url ? first : await getText(page));
    const table = $('table').first();
    if (!table.find('caption').text().includes('Browse benchmarks'))
      throw new Error('Unexpected directory markup: ' + page);
    for (const row of table.find('tr').toArray()) {
      const link = $(row).find('a').first(),
        path = link.attr('href');
      if (!path?.startsWith('/benchmarks/')) continue;
      const slug = path.slice(12).toLowerCase();
      const cells = $(row).find('td');
      const b = {
        id: llmId(slug),
        name: link.text().trim(),
        domain: domain(cells.eq(1).text().trim()),
        url: host + path,
        models: Number(cells.eq(2).text().trim()),
      };
      if (entries.has(b.id) && entries.get(b.id)?.url !== b.url) b.id += '_' + entries.size;
      entries.set(b.id, b);
    }
  }
  const targets = [...entries.values()].filter((b) => b.models > 0).sort((a, b) => b.models - a.models);
  console.log('LLM Stats 目录', entries.size, '含成绩', targets.length);
  for (const [idx, b] of targets.entries()) {
    if (b.url.includes('/benchmarks/datasets/')) {
      warnings.push(b.name + ' · 目录链接为数据集说明页，无可确认的模型榜单');
      continue;
    }
    if (idx % 50 === 0) console.log('LLM Stats', idx, '/', targets.length, '已读取', scores.length);
    try {
      const $ = load(await getText(b.url));
      const table = $('table')
        .filter((_, t) => $(t).find('th').eq(2).text().trim() === 'Score')
        .first();
      if (!table.length) {
        warnings.push('页面无标准成绩表 ' + b.name);
        continue;
      }
      const begin = scores.length;
      for (const row of table.find('tbody tr').toArray()) {
        const cell = $(row).find('td');
        const model = cell.eq(1).find('a[href^="/models/"]').first().text().trim();
        const raw = cell.eq(2).text().replaceAll(',', '').trim();
        const value = Number(raw.replace('%', ''));
        if (!model || !raw || !Number.isFinite(value)) continue;
        scores.push({
          benchmark: b.id,
          model,
          organization: cell.eq(1).find('img').attr('alt'),
          value,
          metric: 'Score',
          unit: raw.endsWith('%') ? '%' : 'score',
          url: b.url,
          protocol: 'LLM Stats · 网页原始分数',
          comparable: false,
          sourceRank: Number(cell.eq(0).text()) || undefined,
          kind: 'archive',
        });
      }
      if (scores.length === begin) warnings.push('未解析到有效成绩 ' + b.name);
    } catch (e) {
      warnings.push(b.name + ' ' + String(e));
      if (/HTTP (403|429)/.test(String(e))) break;
    }
  }
  if (!entries.size || !scores.length) throw new Error('No LLM Stats data');
  warnings.unshift(
    '网页收录 ' +
      entries.size +
      ' 项，目录中 ' +
      targets.length +
      ' 项标有模型数。读取到 ' +
      new Set(scores.map((s) => s.benchmark)).size +
      ' 项公开首屏成绩。',
  );
  return { benchmarks: [...entries.values()].map(({ models: _, ...b }) => b), scores, warnings };
}

export async function arcPrize(): Promise<Batch> {
  const url = 'https://arcprize.org/leaderboard';
  const $ = load(await getText(url));
  const names = ['ARC-AGI-1', 'ARC-AGI-2', 'ARC-AGI-3 · Standard', 'ARC-AGI-3 · Adapter'];
  const benchmarks = names.map((name, i) => ({
    id: ['arc_agi_1', 'arc_agi_2', 'arc_agi_3', 'arc_agi_3_adapter'][i],
    name,
    domain: 'reasoning',
    url,
  }));
  const scores: Score[] = [];
  for (const table of $('table').toArray()) {
    const model = $(table).find('caption').text().trim();
    if (!model || !$(table).find('thead').text().includes('ARC-AGI-1')) continue;
    for (const row of $(table).find('tbody tr').toArray()) {
      const cells = $(row).children();
      if (cells.length !== 8) continue;
      const effort = cells.eq(0).text().trim(),
        reported = cells.eq(1).text().trim();
      benchmarks.forEach((b, i) => {
        const text = cells
            .eq(i + 2)
            .text()
            .trim(),
          match = /^([\d.]+)%$/.exec(text);
        if (match && Number.isFinite(+match[1]))
          scores.push({
            benchmark: b.id,
            model,
            value: +match[1],
            reported,
            unit: '%',
            metric: 'Score',
            url,
            protocol: 'ARC Prize · ' + b.name,
            comparable: false,
            kind: 'official',
            notes: [effort, '官网成绩，含可能的预览与不同测试集'].filter(Boolean).join(' · '),
          });
      });
    }
  }
  if (!scores.length) throw new Error('ARC Prize 表格格式已变化');
  return { benchmarks, scores };
}
export const sources: Source[] = [
  {
    id: 'llm-stats',
    name: 'LLM Stats',
    url: host + '/benchmarks/',
    terms: host + '/legal/terms-of-service/',
    author: 'LLM Stats',
    license: 'LLM Stats · 网页署名条款',
    policy: 'open',
    notice:
      'Data by LLM Stats (https://llm-stats.com). Website benchmark table values and names, normalized to our schema. When reusing, visibly credit and link to https://llm-stats.com. Terms: https://llm-stats.com/legal/terms-of-service/',
    description: '网页目录和各评测首屏成绩，保留原始量纲。仅访问公开网页，未使用商业 API。',
    collect: collectStats,
  },
  {
    id: 'arc-prize',
    name: 'ARC Prize',
    url: 'https://arcprize.org/leaderboard',
    terms: 'https://arcprize.org/leaderboard',
    author: 'ARC Prize Foundation',
    license: '公开榜单 · 未确认再分发',
    policy: 'local',
    description: 'ARC-AGI 各版本与模式的公开成绩，保留测试集与预览限制。',
    collect: arcPrize,
  },
  {
    id: 'artificial-analysis',
    name: 'Artificial Analysis',
    url: 'https://artificialanalysis.ai/',
    terms: 'https://artificialanalysis.ai/data-api',
    author: 'Artificial Analysis',
    license: 'API 再分发需单独授权',
    policy: 'link',
    description: '官网提供智能指数和成本指标，仅链接。',
  },
  {
    id: 'opencompass',
    name: 'OpenCompass Hub',
    url: 'https://hub.opencompass.org.cn/home',
    terms: 'https://rank.opencompass.org.cn/leaderboard-llm-v2',
    author: 'OpenCompass',
    license: '成绩再分发条件待核实',
    policy: 'link',
    description: '评测集与 CompassRank 官方入口。',
  },
  {
    id: 'claire',
    name: 'Claire Benchmark Radar',
    url: 'https://github.com/Claire1217/benchmark-radar',
    terms: 'https://github.com/Claire1217/benchmark-radar#license-status',
    author: 'Claire1217',
    license: '未声明开放许可',
    policy: 'link',
    description: '新评测发现与关注度。',
  },
];
