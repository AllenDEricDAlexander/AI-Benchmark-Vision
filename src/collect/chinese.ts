import type { Batch, Bench, Score, Source } from './contract';
import { getText } from './http';

type Table = { title: string; columns: string[]; rows: string[][] };
const timeout = { ttl: 7 * 86400, maxBytes: 2_000_000 };

const CEVAL_REPO = 'https://github.com/hkust-nlp/ceval';
const CMMLU_REPO = 'https://github.com/haonan-li/CMMLU';
const SUPERCLUE_REPO = 'https://github.com/CLUEbenchmark/SuperCLUE';
const AGENT_REPO = 'https://github.com/CLUEbenchmark/SuperCLUE-Agent';

function cell(value: string): string {
  return value
    .trim()
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/<br\s*\/?\s*>/gi, '')
    .replace(/<\/?(?:b|strong|sub|sup)>/gi, '')
    .replace(/\*\*|`/g, '')
    .trim();
}

function cells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|\s*/, '')
    .replace(/\s*\|$/, '')
    .split(/(?<!\\)\|/)
    .map((part) => cell(part.replace(/\\\|/g, '|')));
}

function tables(markdown: string): Table[] {
  const lines = markdown.split(/\r?\n/);
  const found: Table[] = [];
  let title = '';
  for (let index = 0; index < lines.length; index++) {
    const heading = /^#{1,6}\s+(.+)$/.exec(lines[index]);
    const summary = /^\s*<summary>(.+)<\/summary>\s*$/i.exec(lines[index]);
    if (heading || summary) title = (heading ?? summary)![1].trim();
    if (!/^\s*\|/.test(lines[index]) || !/^\s*\|/.test(lines[index + 1] ?? '')) continue;
    const columns = cells(lines[index]);
    const separator = cells(lines[index + 1]);
    if (
      columns.length < 2 ||
      separator.length !== columns.length ||
      !separator.every((s) => /^:?-+:?$/.test(s))
    )
      continue;
    const rows: string[][] = [];
    index += 2;
    while (index < lines.length && /^\s*\|/.test(lines[index])) {
      rows.push(cells(lines[index]));
      index++;
    }
    index--;
    found.push({ title, columns, rows });
  }
  return found;
}

function fromSection(markdown: string, start: string, end: string): string {
  const begin = markdown.indexOf(start);
  const stop = markdown.indexOf(end, begin + start.length);
  if (begin < 0 || stop < 0 || stop <= begin)
    throw new Error('Official leaderboard section missing: ' + start);
  return markdown.slice(begin, stop);
}

function number(raw: string): number | undefined {
  if (!/^\d+(?:\.\d+)?\s*%?$/.test(raw)) return;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value) || value > 100 || value < 0) return;
  return value;
}

function makeScore(
  benchmark: Bench,
  row: {
    model: string;
    organization?: string;
    value: number;
    metric: string;
    unit: string;
    protocol: string;
    version: string;
    url: string;
    notes?: string;
    comparable?: boolean;
  },
): Score {
  return {
    benchmark: benchmark.id,
    model: row.model,
    organization: row.organization,
    value: row.value,
    metric: row.metric,
    unit: row.unit,
    lower: false,
    protocol: row.protocol,
    version: row.version,
    url: row.url,
    comparable: row.comparable ?? true,
    kind: 'official',
    notes: row.notes,
    noExport: true,
  };
}

const ceval: Bench = {
  id: 'c_eval',
  name: 'C-Eval',
  domain: 'knowledge',
  aliases: ['CEval'],
  url: 'https://cevalbenchmark.com/',
  description: '中文综合学科知识与推理能力评估。完整测试、难题子集、验证集及提示样例数量分开比较。',
};

const cmmlu: Bench = {
  id: 'cmmlu',
  name: 'CMMLU',
  domain: 'knowledge',
  aliases: ['Chinese Massive Multitask Language Understanding'],
  url: CMMLU_REPO,
  description: '中文多任务语言理解评估。保留零样例、五样例、总体与不同学科类别。',
};

const superclue: Bench = {
  id: 'superclue',
  name: 'SuperCLUE',
  domain: 'general',
  url: SUPERCLUE_REPO,
  description: '中文通用大模型综合能力评估。总分、开放问答、客观题及基础能力分项保留各自指标。',
};

const superclueAgent: Bench = {
  id: 'superclue_agent',
  name: 'SuperCLUE-Agent',
  domain: 'agent',
  url: AGENT_REPO,
  description: '中文原生智能体能力评估。工具使用、任务规划、长短期记忆与十大基础任务。',
};

export function parseCeval(markdown: string): Batch {
  const content = fromSection(markdown, '## Leaderboard', '## Data');
  const required = new Set([
    'Zero-shot',
    'Five-shot',
    'C-Eval Hard Leaderboard',
    'Results On Validation Split',
  ]);
  const scores: Score[] = [];
  for (const t of tables(content)) {
    if (!required.delete(t.title)) continue;
    const before = scores.length;
    if (t.columns[0] !== 'Model') throw new Error('Unexpected C-Eval leaderboard model column');
    const test = t.title === 'Zero-shot' || t.title === 'Five-shot';
    const subset = test ? '完整测试集' : t.title === 'C-Eval Hard Leaderboard' ? 'Hard 难题子集' : '验证集';
    const url = CEVAL_REPO + '/blob/main/README.md#' + t.title.toLowerCase().replace(/\s+/g, '-');
    for (const row of t.rows) {
      if (row.length !== t.columns.length || !row[0]) continue;
      for (let i = 1; i < t.columns.length; i++) {
        const value = number(row[i]);
        if (value === undefined) continue;
        const shot = test ? t.title : t.columns[i];
        if (!['Zero-shot', 'Five-shot'].includes(shot)) throw Error('Unknown C-Eval prompt setting ' + shot);
        scores.push(
          makeScore(ceval, {
            model: row[0],
            value,
            metric: test && t.columns[i] !== 'Average' ? 'accuracy · ' + t.columns[i] : 'accuracy',
            unit: 'percent',
            protocol: '项目作者初始评测 · ' + subset + ' · ' + shot,
            version: '2023 initial release · ' + subset,
            url,
            notes: '官方仓库初始发布结果；原始表格以百分数记录。',
          }),
        );
      }
    }
    if (scores.length === before) throw Error('Empty C-Eval result table: ' + t.title);
  }
  if (required.size || !scores.length)
    throw new Error('Incomplete C-Eval initial tables: ' + [...required].join(', '));
  return {
    benchmarks: [ceval],
    scores,
    version: '2023 initial-release tables',
    warnings: [
      'C-Eval 已停止维护原提交榜单（官网 2025/07/26 公告）。本次读取可访问的官方仓库初始结果，不表示历史网页所有提交记录。',
      '完整测试集、Hard 难题子集、验证集及零/五样例分开建组。初始公开评测有相关条件说明，但未逐次复查。',
    ],
  };
}

export function parseCmmlu(markdown: string): Batch {
  const required = new Set(['Five-shot', 'Zero-shot']);
  const content = fromSection(markdown, '## Leaderboard', '## How to submit');
  const scores: Score[] = [];
  for (const table of tables(content)) {
    if (!required.delete(table.title)) continue;
    const before = scores.length;
    if (table.columns[0] !== 'Model' || table.columns.at(-1) !== 'Average')
      throw Error('Unexpected CMMLU result table format');
    let access = '未列访问类型';
    for (const row of table.rows) {
      if (row.length === 1 && /access models|models with limited access/i.test(row[0])) {
        access = row[0];
        continue;
      }
      if (row.length !== table.columns.length || !row[0] || /^random$/i.test(row[0])) continue;
      for (let i = 1; i < table.columns.length; i++) {
        const value = number(row[i]);
        if (value === undefined) continue;
        scores.push(
          makeScore(cmmlu, {
            model: row[0],
            value,
            metric: table.columns[i] === 'Average' ? 'accuracy' : 'accuracy · ' + table.columns[i],
            unit: 'percent',
            protocol: '官方 README 评测设置 · ' + table.title,
            version: 'Published CMMLU leaderboard',
            url: CMMLU_REPO + '/blob/master/README_EN.md#leaderboard',
            notes: access + ' · 原表未逐行标记评测执行方；保留项目公布结果。',
          }),
        );
      }
    }
    if (scores.length === before) throw Error('Empty CMMLU result table: ' + table.title);
  }
  if (required.size || !scores.length) throw Error('Incomplete CMMLU result tables');
  return {
    benchmarks: [cmmlu],
    scores,
    version: 'Public README leaderboard archive',
    warnings: [
      '使用 CMMLU 官方 README 的 Five-shot 和 Zero-shot 表；模型访问类型保留在备注中，随机作答基线未计为模型。',
      '来源许可中明确数据集为 CC BY-NC-SA 4.0，榜单再发布条件未单独确认；仅本地使用。',
    ],
  };
}

type ClueConfig = {
  bench: Bench;
  repo: string;
  content: string;
  headings: Record<string, string>;
  version: string;
};

function clueScores(config: ClueConfig): Score[] {
  const remaining = new Set(Object.keys(config.headings));
  const scores: Score[] = [];
  const organizations = new Map<string, string>();
  const accessModes = new Map<string, string>();
  const sourceTables = tables(config.content);
  for (const t of sourceTables) {
    const modelIndex = t.columns.indexOf('模型');
    if (modelIndex < 0) continue;
    const orgIndex = t.columns.indexOf('机构');
    const accessIndex = t.columns.indexOf('使用');
    for (const row of t.rows) {
      if (row.length !== t.columns.length) continue;
      if (orgIndex >= 0 && row[orgIndex]) organizations.set(row[modelIndex], row[orgIndex]);
      if (accessIndex >= 0 && row[accessIndex]) accessModes.set(row[modelIndex], row[accessIndex]);
    }
  }
  for (const table of sourceTables) {
    if (!remaining.delete(table.title)) continue;
    const before = scores.length;
    const first = config.headings[table.title];
    const modelIndex = table.columns.indexOf('模型');
    if (modelIndex < 0) throw new Error('Missing SuperCLUE model column');
    const orgIndex = table.columns.indexOf('机构');
    const excluded = new Set(['排名', '序号', '模型', '机构', '使用']);
    for (const row of table.rows) {
      if (row.length !== table.columns.length || !row[modelIndex]) continue;
      for (let i = 0; i < table.columns.length; i++) {
        const metric = table.columns[i];
        if (excluded.has(metric)) continue;
        // OPEN and OPT are already recorded in their respective detailed tables.
        if (first === '总排行榜' && metric !== '总分') continue;
        const value = number(row[i]);
        if (value === undefined) continue;
        const name = row[modelIndex];
        scores.push(
          makeScore(config.bench, {
            model: name,
            organization: row[orgIndex] || organizations.get(name),
            value,
            metric: metric === '总分' ? '总分' : metric,
            unit: 'score',
            protocol: config.version + ' · ' + first + ' · 同一发布表 (0–100 分)',
            version: config.version,
            url: config.repo + '/blob/main/README.md',
            notes: [table.title, accessModes.get(name) ? '访问方式：' + accessModes.get(name) : '']
              .filter(Boolean)
              .join(' · '),
          }),
        );
      }
    }
    if (scores.length === before) throw Error('Empty SuperCLUE result table: ' + table.title);
  }
  if (remaining.size || !scores.length)
    throw new Error('Incomplete SuperCLUE tables: ' + [...remaining].join(', '));
  return scores;
}

export function parseSuperclue(markdown: string): Batch {
  const content = fromSection(markdown, '### SuperCLUE总排行榜（2023年12月）', '### 23-11月测评改进');
  const version = '2023-12 published results';
  const headings = {
    'SuperCLUE总排行榜（2023年12月）': '总排行榜',
    'SuperCLUE-OPEN多轮开放问题排行榜（2023年12月）': 'OPEN 多轮开放问题',
    'SuperCLUE-OPT三大能力客观题排行榜（2023年12月）': 'OPT 客观题',
    'SuperCLUE十大基础能力排行榜（2023年12月）': '十大基础能力',
  };
  return {
    benchmarks: [superclue],
    version,
    scores: clueScores({ bench: superclue, repo: SUPERCLUE_REPO, content, headings, version }),
    warnings: [
      '仅使用官方公开 README 中明确为 2023 年 12 月的归档成绩。总排行榜的 OPEN/OPT 列与相应详细表重复，开源榜单是总体子集，已排除重复视图。',
      '不同月份与发布表、指标、访问方式保持来源信息；未接入当前网站的动态榜单。',
    ],
  };
}

export function parseSuperclueAgent(markdown: string): Batch {
  const content = fromSection(markdown, '## 排行榜', '## 示例');
  const version = '2023 official leaderboard archive';
  return {
    benchmarks: [superclueAgent],
    version,
    scores: clueScores({
      bench: superclueAgent,
      repo: AGENT_REPO,
      content,
      version,
      headings: {
        'SuperCLUE-Agent三大能力': '三大能力',
        'SuperCLUE-Agent十大基础任务': '十大基础任务',
      },
    }),
    warnings: ['官方仓库历史成绩；具体运行时间和所有提示参数未逐条公开。同表、同指标可查看公布数值。'],
  };
}

export const sources: Source[] = [
  {
    id: 'c-eval',
    name: 'C-Eval 官方历史评测',
    author: 'C-Eval · Huang et al. (2023)',
    url: CEVAL_REPO + '#leaderboard',
    license: 'README describes MIT work; dataset CC BY-NC-SA 4.0; result redistribution unconfirmed',
    terms: CEVAL_REPO + '#licenses',
    policy: 'local',
    description: '2023 初始官方评测的测试、Hard 子集和验证集成绩。',
    notice:
      'C-EVAL: A Multi-Level Multi-Discipline Chinese Evaluation Suite for Foundation Models, NeurIPS 2023. https://arxiv.org/abs/2305.08322 . Project-website public historical leaderboard was discontinued on 2025-07-26. Published GitHub benchmark tables are cited individually; the dataset and leaderboard terms remain separate.',
    collect: async () =>
      parseCeval(await getText('https://raw.githubusercontent.com/hkust-nlp/ceval/main/README.md', timeout)),
  },
  {
    id: 'cmmlu',
    name: 'CMMLU 官方历史排行榜',
    author: 'Haonan Li et al. (2023)',
    url: CMMLU_REPO + '/blob/master/README_EN.md#leaderboard',
    license: 'Dataset CC BY-NC-SA 4.0; leaderboard redistribution unconfirmed',
    terms: CMMLU_REPO + '/blob/master/README_EN.md#license',
    policy: 'local',
    description: '官方仓库公布的零样例、五样例及学科成绩。',
    notice:
      'CMMLU: Measuring massive multitask language understanding in Chinese, arXiv:2306.09212, https://arxiv.org/abs/2306.09212 . Credit to original benchmark authors and submitting model teams. Dataset license does not establish leaderboard redistribution rights.',
    collect: async () =>
      parseCmmlu(
        await getText('https://raw.githubusercontent.com/haonan-li/CMMLU/master/README_EN.md', timeout),
      ),
  },
  {
    id: 'superclue',
    name: 'SuperCLUE 归档',
    author: 'CLUEbenchmark / SuperCLUE project',
    url: SUPERCLUE_REPO,
    license: 'No leaderboard redistribution license confirmed',
    terms: SUPERCLUE_REPO + '/blob/main/README.md',
    policy: 'local',
    description: '2023 年 12 月官方公布中文综合能力、开放、客观及基础能力成绩。',
    notice:
      'SuperCLUE: A Comprehensive Chinese Large Language Model Benchmark, arXiv:2307.15020, https://arxiv.org/abs/2307.15020 . All result rows link the project repository archive. Source terms govern public reuse.',
    collect: async () =>
      parseSuperclue(
        await getText('https://raw.githubusercontent.com/CLUEbenchmark/SuperCLUE/main/README.md', timeout),
      ),
  },
  {
    id: 'superclue-agent',
    name: 'SuperCLUE-Agent 归档',
    author: 'CLUEbenchmark / SuperCLUE-Agent project',
    url: AGENT_REPO + '#排行榜',
    license: 'No leaderboard redistribution license confirmed',
    terms: AGENT_REPO + '/blob/main/README.md',
    policy: 'local',
    description: '官方仓库的中文 Agent 三大能力与十大基础任务归档成绩。',
    notice:
      'SuperCLUE-Agent benchmark project, https://github.com/CLUEbenchmark/SuperCLUE-Agent . Link and credit the original result tables and model publishers. Source terms govern public reuse.',
    collect: async () =>
      parseSuperclueAgent(
        await getText(
          'https://raw.githubusercontent.com/CLUEbenchmark/SuperCLUE-Agent/main/README.md',
          timeout,
        ),
      ),
  },
];
