import { parse } from 'yaml';
import type { Batch, Bench, Report, Score, Source } from '../contract';
import { getText } from '../http';

const tag = 'v0.18.0';
const rawRoot = `https://raw.githubusercontent.com/ktwu01/benchmark-radar/${tag}`;
const githubRoot = `https://github.com/ktwu01/benchmark-radar/blob/${tag}`;

type RadarBench = {
  id: string;
  name: string;
  domain: string;
  aliases?: string[];
  url?: string;
  released?: string;
  caveat?: string;
};
type RadarReport = {
  id: string;
  organization: string;
  model: string;
  published: string;
  url: string;
  document_type: string;
  basis?: string;
  compiled_from?: string;
  retrieved_at?: string;
  compiled_as_of?: string;
  benchmarks: string[];
  tracker_benchmarks?: string[];
  source_urls?: string[];
};
type RadarCards = {
  schema_version: number;
  benchmarks: RadarBench[];
  model_cards: RadarReport[];
  source_documents: Array<{ id: string; url: string; publisher: string; name: string }>;
};
type RadarObservation = {
  benchmark_id: string;
  instrument: string;
  protocol: string;
  model: string;
  organization: string;
  source_id: string;
  reported_at: string;
  value: number;
  read_from: string;
  measurement_kind?: string;
  reported_by?: string;
  measured_by?: string;
};
type RadarScores = {
  schema_version: number;
  benchmarks: Array<{ benchmark_id: string; metric: string; direction: string; unit: string }>;
  results: RadarObservation[];
};

export const notices = `Benchmark Radar, Wu et al. (2026), arXiv:2609.11115 (https://arxiv.org/abs/2609.11115).
Historical tag v0.18.0; benchmark data and source files only. Data includes report-tracker records curated by Jason Wei, 2026 release-eval matrix (https://x.com/_jasonwei/status/2120283338640621826). Report-specific source URL, compilation provenance, tracker flags and score protocols remain attached to the normalized records.
Source licensing at the pinned tag: data files MIT; technical report and editorial content CC BY-NC-SA 4.0; third-party terms remain applicable (https://github.com/ktwu01/benchmark-radar/blob/v0.18.0/LICENSE-CONTENT.md). Current website and bulk redistribution terms are maintained separately (https://github.com/ktwu01/benchmark-radar/blob/main/LICENSE-CONTENT.md).
For the classification framework see Benchmarks' First Exam, arXiv:2612.02337.

MIT License

Copyright (c) 2026 ktwu01

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.`;

export async function loadRadarCards(): Promise<RadarCards> {
  // Read the shared cache for every source invocation so its artifact provenance is captured.
  const text = await getText(rawRoot + '/data/model_cards.yml', { ttl: 31536000, maxBytes: 2_000_000 });
  const cards = parse(text) as RadarCards;
  if (
    cards.schema_version !== 1 ||
    cards.benchmarks?.length !== 463 ||
    cards.model_cards?.length !== 121 ||
    !Array.isArray(cards.source_documents)
  ) {
    throw new Error('Unexpected Benchmark Radar v0.18.0 report registry shape or count');
  }
  return cards;
}

export function radarBenchmarks(cards: RadarCards): Bench[] {
  return cards.benchmarks.map((b) => ({
    id: b.id,
    name: b.name,
    domain: b.domain,
    aliases: b.aliases ?? [],
    url: b.url,
    released: b.released,
    description: b.caveat,
  }));
}

function knownProtocol(protocol: string): boolean {
  // Vague table labels cannot establish comparability across independently evaluated models.
  return !/\bas (printed|reported|listed)\b|unknown|unspecified|not specified|not established|unexplained|not reported|without specifying/i.test(
    protocol,
  );
}

export function normalizeRadar(cards: RadarCards, scores: RadarScores): Batch {
  if (scores.schema_version !== 1 || scores.results?.length !== 931 || !Array.isArray(scores.benchmarks)) {
    throw new Error('Unexpected Benchmark Radar v0.18.0 score data shape or count');
  }
  const benchmarks = radarBenchmarks(cards);
  const knownBench = new Set(benchmarks.map((b) => b.id));
  const documents = new Map(
    [...cards.source_documents, ...cards.model_cards].map((item) => [item.id, item.url]),
  );
  const reports: Report[] = cards.model_cards.map((card) => {
    const tracker = new Set(card.tracker_benchmarks ?? []);
    const adopted = Array.from(new Set(card.benchmarks));
    if (adopted.some((id) => !knownBench.has(id)) || [...tracker].some((id) => !adopted.includes(id))) {
      throw new Error('Unmapped benchmark in report ' + card.id);
    }
    return {
      id: card.id,
      lab: card.organization,
      model: card.model,
      published: card.published,
      url: card.url,
      kind: card.document_type,
      basis: card.basis ?? 'original-source curation',
      compiledFrom: card.compiled_from,
      status: 'reference',
      mentions: adopted.map((benchmark) => ({
        benchmark,
        tracker: tracker.has(benchmark),
        locator: githubRoot + '/data/model_cards.yml',
      })),
    };
  });
  const mentions = reports.reduce((count, report) => count + report.mentions.length, 0);
  if (new Set(reports.map((r) => r.id)).size !== 121 || mentions !== 1919 || knownBench.size !== 463) {
    throw new Error('Benchmark Radar pinned adoption totals do not match reference');
  }

  const metricDefs = new Map(scores.benchmarks.map((def) => [def.benchmark_id, def]));
  const observations: Score[] = scores.results.map((row) => {
    const metric = metricDefs.get(row.benchmark_id);
    const url = documents.get(row.source_id);
    if (
      !metric ||
      !url ||
      !knownBench.has(row.benchmark_id) ||
      !Number.isFinite(row.value) ||
      !row.instrument ||
      !row.protocol
    ) {
      throw new Error('Incomplete score input in Benchmark Radar record ' + row.source_id);
    }
    const publisherRun = row.measurement_kind === 'benchmark_publisher_run';
    const notes = [
      'Benchmark Radar ' + tag + ' record ' + row.source_id,
      'extraction: ' + row.read_from,
      row.measurement_kind ? 'measurement: ' + row.measurement_kind : undefined,
      row.reported_by ? 'reported by: ' + row.reported_by : undefined,
      row.measured_by ? 'measured by: ' + row.measured_by : undefined,
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      benchmark: row.benchmark_id,
      model: row.model,
      organization: row.organization,
      value: row.value,
      metric: metric.metric,
      unit: metric.unit,
      lower: metric.direction === 'lower_is_better',
      url,
      protocol: row.protocol,
      version: row.instrument,
      comparable: publisherRun && knownProtocol(row.protocol),
      kind: publisherRun ? 'official' : 'archive',
      reported: row.reported_at,
      notes,
      noExport: true,
    };
  });

  return {
    benchmarks,
    scores: observations,
    reports,
    version: tag,
    warnings: [
      '固定参考样本，463 个登记评测中 370 个在报告实际出现。含发布矩阵转录，未经本项目逐份原文审阅。所有正式采用率仅使用此参考集合与已复核报告。',
      '931 条历史成绩为数据文件所录数字，保留 instrument、protocol、原始出处，未知协议仅作明细展示。',
    ],
  };
}

export const radarSource: Source = {
  id: 'radar',
  name: 'Benchmark Radar · v0.18.0',
  url: 'https://github.com/ktwu01/benchmark-radar/releases/tag/' + tag,
  author: 'Wu et al.; Jason Wei (release-eval matrix)',
  license: 'MIT (tagged data); third-party terms',
  terms: githubRoot + '/LICENSE-CONTENT.md',
  policy: 'local',
  description: '固定历史报告、目录及文档成绩；保留基准评测版本、引用与转录证据',
  notice: notices,
  collect: async () => {
    const cards = await loadRadarCards();
    const yaml = await getText(rawRoot + '/data/benchmark_scores.yml', {
      ttl: 31536000,
      maxBytes: 2_000_000,
    });
    return normalizeRadar(cards, parse(yaml) as RadarScores);
  },
};

export type { RadarCards, RadarScores };
