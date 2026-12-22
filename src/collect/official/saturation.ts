import { readFileSync } from 'node:fs';
import { parse } from 'csv-parse/sync';
import type { Batch, Bench, Score, Source } from '../contract';
import { getText } from '../http';
import {
  finish,
  githubFile,
  isoDate,
  joined,
  object,
  optionalMetric,
  rawGithub,
  req,
  sourceUrl,
  str,
} from './helpers';

const repo = 'evaleval/benchmark-saturation';
const path = 'data/manual_annotation_data.csv';
const url = githubFile(repo, 'main', path);
const notice = readFileSync(new URL('./licenses/benchmark-saturation.txt', import.meta.url), 'utf8');

// Exact source-row identities only. The study sometimes concerns an ambiguous
// instrument or subset, so those records use their original study IDs.
const matches: Record<string, [string, string, string]> = {
  'Math (math 500)': ['math_500', 'MATH-500', 'math'],
  'MMLU-Pro: A More Robust and Challenging Multi-Task Language Understanding Benchmark': [
    'mmlu_pro',
    'MMLU-Pro',
    'knowledge',
  ],
  'Big Bench Hard (BBH)': ['bbh', 'BBH', 'uncategorized'],
  'ARC-AGI': ['arc_agi', 'ARC-AGI', 'reasoning'],
  'MMLU: Measuring Massive Multitask Language Understanding': ['mmlu', 'MMLU', 'knowledge'],
  Winogrande: ['winogrande', 'WinoGrande', 'reasoning'],
  HellaSwag: ['hellaswag', 'HellaSwag', 'reasoning'],
  GSM8K: ['gsm8k', 'GSM8K', 'math'],
  TruthfulQA: ['truthfulqa', 'TruthfulQA', 'factuality'],
  'LiveCodeBench: Holistic and Contamination Free Evaluation of Large Language Models for Code': [
    'livecodebench',
    'LiveCodeBench',
    'coding',
  ],
  'LiveBench: A Challenging, Contamination-Free LLM Benchmark': ['livebench', 'LiveBench', 'general'],
  'AIME 2025': ['aime', 'AIME', 'math'],
  SimpleQA: ['simpleqa', 'SimpleQA', 'factuality'],
  'Multilingual Massive Multitask Language Understanding (MMMLU)': ['mmmlu', 'MMMLU', 'multilingual'],
  'Global MMLU': ['global_mmlu', 'Global-MMLU', 'uncategorized'],
  'MGSM (Multilingual Grade School Math (MGSM) benchmark)': ['mgsm', 'MGSM', 'uncategorized'],
  HumanEval: ['humaneval', 'HumanEval', 'coding'],
  MBPP: ['mbpp', 'MBPP', 'coding'],
  DROP: ['drop', 'DROP', 'reasoning'],
  TriviaQA: ['triviaqa', 'TriviaQA', 'uncategorized'],
  'AGI Eval': ['agieval', 'AGIEval', 'knowledge'],
  'MMLU-Redux': ['mmlu_redux', 'MMLU-Redux', 'knowledge'],
  'Arena-Hard (Arena-Hard-Auto-v0.1)': ['arena_hard', 'Arena-Hard', 'human_preference'],
  'Humanity’s Last Exam': ['hle', "Humanity's Last Exam", 'reasoning'],
  IFEval: ['ifeval', 'IFEval', 'instruction_following'],
  'Terminal Bench': ['terminal_bench', 'Terminal-Bench', 'agent'],
  'Terminal Bench 2.0': ['terminal_bench', 'Terminal-Bench', 'agent'],
  'τ2-Bench': ['tau2_bench', 'tau2-bench', 'tool_use'],
  FrontierMath: ['frontiermath', 'FrontierMath', 'uncategorized'],
};

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function date(value: unknown): string | undefined {
  const match = str(value)?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return isoDate(value);
  return isoDate(`${match[3]}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`);
}

export function parseSaturation(input: string): Batch {
  const rows: unknown[] = parse(input, { columns: true, bom: true, skip_empty_lines: true });
  const scores: Score[] = [];
  const benchmarks = new Map<string, Bench>();
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const item of rows) {
    const row = object(item, 'saturation annotation');
    const name = str(row.Name);
    if (!name) continue;
    const id = req(row.ID, 'saturation annotation ID');
    if (!/^\d+$/.test(id) || seen.has(id))
      throw new Error(`Invalid or duplicate saturation annotation ${id}`);
    seen.add(id);
    const alias = normalizeName(name);
    const match = matches[alias];
    const benchmark: Bench = match
      ? { id: match[0], name: match[1], domain: match[2], aliases: [alias] }
      : {
          id: `saturation_${id}`,
          name: alias,
          domain: 'uncategorized',
          released: date(row['Released Date']),
          url,
        };
    if (!benchmarks.has(benchmark.id)) benchmarks.set(benchmark.id, benchmark);
    const index = optionalMetric(row['Saturation Index'], 'Saturation Index', 1);
    const mean = optionalMetric(row['Mean (top-5 models)'], 'Top-five mean');
    const sourceText = str(
      row['Saturation Time Metadata\n(Top-Performing five Models: Performance and Rankings) '],
    );
    const citedLinks = [...new Set(sourceText?.match(/https?:\/\/[^\s,;<>\])]+/g) ?? [])];
    const metricLabel = req(row.Metric, 'saturation source metric');
    const common = {
      benchmark: benchmark.id,
      model: 'Top-five model set (study aggregate)',
      version: alias,
      protocol: `Benchmark Saturation study row ${id} · ${alias} · Top-five curated results · Source metric ${metricLabel}`,
      comparable: false,
      kind: 'archive' as const,
      url,
    };
    // These are calculations by the MIT-licensed study. Do not confuse them with
    // model runs or place the underlying third-party numbers in an open export.
    if (index !== undefined)
      scores.push({
        ...common,
        metric: 'Saturation index',
        value: index,
        unit: 'index',
        notes: str(row['Saturation Index (interpreted) ']),
      });
    if (mean !== undefined)
      scores.push({ ...common, metric: 'Top-five mean', value: mean, unit: 'source score' });
    const pairs = (str(row.top5_models_extracted) ?? '')
      .split(/;|\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    const raw = pairs.map((pair) => {
      const found = pair.match(/^(.+?)(?:\s*:\s*|\s+)(\d+(?:\.\d+)?)\s*%?$/);
      if (!found) return null;
      return [found[1].trim(), Number(found[2])] as const;
    });
    for (const [i, pair] of raw.entries()) {
      if (!pair) {
        warnings.push(`Saturation annotation ${id}: could not parse top-score label ${i + 1}`);
        continue;
      }
      const originalCell = str(row[`top model ${i + 1}`]);
      const originalValue = optionalMetric(originalCell, 'Top-five source number');
      // SQuaD v2 has extraction values at three decimals and separate score
      // columns rounded to one. Validate against the reported column precision.
      const decimals = originalCell?.match(/\.(\d+)$/)?.[1].length ?? 0;
      const tolerance = 0.5 * 10 ** -decimals + Number.EPSILON * 100;
      if (originalValue === undefined || Math.abs(originalValue - pair[1]) > tolerance) {
        warnings.push(`Saturation annotation ${id}: inconsistent score field ${i + 1}`);
        continue;
      }
      scores.push({
        ...common,
        model: pair[0],
        metric: `Curated source score (${metricLabel})`,
        value: pair[1],
        unit: 'source score',
        url: sourceUrl(citedLinks[0], url),
        notes: joined([
          citedLinks.length > 0 && `Study cites: ${citedLinks.join(', ')}`,
          originalValue !== pair[1] && `Rounded study score column: ${originalValue}`,
          `Annotation file ${url}`,
          'Original protocols are heterogeneous and publisher redistribution terms remain unconfirmed.',
        ]),
        noExport: true,
      });
    }
  }
  return finish([...benchmarks.values()], scores, warnings.length ? warnings : undefined);
}

export const saturation: Source = {
  id: 'benchmark_saturation',
  name: 'Benchmark Saturation',
  url,
  author: 'Benchmark Saturation contributors',
  license: 'MIT (study annotations and calculations)',
  terms: githubFile(repo, 'main', 'LICENSE'),
  policy: 'open',
  notice: `Benchmark Saturation contributors, 2026. Derived study statistics and selected benchmark descriptions from manual_annotation_data.csv. Underlying third-party model scores retain the original source terms and are excluded from open exports.\n\n${notice}`,
  description: '研究作者编制的 Saturation Index 和 Top-five mean；未确认许可的第三方原始分数只供本地研究。',
  collect: async () =>
    parseSaturation(await getText(rawGithub(repo, 'main', path), { maxBytes: 2 * 1024 * 1024 })),
};
