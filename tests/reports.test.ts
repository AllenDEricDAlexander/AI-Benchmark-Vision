import assert from 'node:assert/strict';
import test from 'node:test';
import { extractCard } from '../src/collect/reports/card-parser';
import { normalizeRadar, type RadarCards, type RadarScores } from '../src/collect/reports/radar';
import type { Bench } from '../src/collect/contract';

const catalog: Bench[] = [
  { id: 'terminal_bench', name: 'Terminal-Bench', domain: 'agent', aliases: ['Terminal Bench'] },
  { id: 'terminal_bench_science', name: 'Terminal-Bench Science', domain: 'science' },
  { id: 'hle', name: "Humanity's Last Exam", domain: 'reasoning', aliases: ['HLE'] },
  { id: 'gpqa_diamond', name: 'GPQA Diamond', domain: 'science', aliases: ['GPQA'] },
  { id: 'gpqa', name: 'GPQA (full)', domain: 'science' },
];
const card = {
  id: 'Lab/Atlas-5',
  model: 'Atlas-5',
  lab: 'Lab',
  published: '2026-12-15',
  url: 'https://huggingface.co/Lab/Atlas-5/blob/sha/README.md',
};

test('Model card extraction records only numeric own-model rows, one mention per family and exact reported variant', () => {
  const text = `## Benchmark Results

| Benchmark | Atlas-5 | Other Model |
| --- | --- | --- |
| Terminal-Bench 2.1 | **70.5** | 95 |
| Terminal-Bench 4.1 | 40.2 | 82 |
| Terminal-Bench Science 0.1 | 35% | 0 |
| HLE | — | 54 |
| GPQA | 74.5 | 83 |
| GPQA Diamond | 90.1 | 72 |
| Overall | 100 | 50 |
| Multi-value Test | 30/55 | 90 |
| Benchmark unavailable | — | 100 |

`;
  const result = extractCard(card, text, catalog);
  assert.equal(result.report.status, 'candidate');
  assert.equal(result.report.url, card.url);
  assert.equal(result.scores.length, 5);
  assert.deepEqual(
    result.report.mentions.map((m) => m.benchmark),
    ['terminal_bench', 'terminal_bench_science', 'card_gpqa', 'gpqa_diamond'],
  );
  assert.deepEqual(
    result.scores.slice(0, 2).map((s) => [s.value, s.version]),
    [
      [70.5, 'Terminal-Bench 2.1'],
      [40.2, 'Terminal-Bench 4.1'],
    ],
  );
  assert.equal(result.scores[2].unit, 'percent');
  assert.ok(result.scores.every((s) => !s.comparable && s.noExport && s.model === card.model));
});

test('HTML tables preserve their column identity, colspan categories and footnotes', () => {
  const html = `## Evaluation
<table>
<thead><tr><th>Benchmark</th><th>Other Model</th><th>Atlas-5<br>(max)</th></tr></thead>
<tr><td colspan="3">Coding</td></tr>
<tr><td>HLE (with tools)</td><td>97.2</td><td><b>40.2</b><sup>*</sup></td></tr>
<tr><td>HLE (without tools)</td><td>99</td><td>21.5</td></tr>
<tr><td>Terminal-Bench</td><td>88</td><td>–</td></tr>
</table>`;
  const result = extractCard(card, html, catalog);
  assert.equal(result.report.mentions.length, 1);
  assert.equal(result.report.mentions[0].benchmark, 'hle');
  assert.deepEqual(
    result.scores.map((s) => [s.value, s.version]),
    [
      [40.2, 'HLE (with tools)'],
      [21.5, 'HLE (without tools)'],
    ],
  );
  assert.match(result.scores[0].notes!, /L2/);
});

test('Tables without own-model column and prose references remain candidate discoveries without scores or mentions', () => {
  const result = extractCard(
    card,
    `## Evaluation
We compare to other published Terminal-Bench results.
| Benchmark | Atlas-50 | Other model |
| --- | --- | --- |
| Terminal-Bench | 80 | 99 |
`,
    catalog,
  );
  assert.equal(result.report.status, 'candidate');
  assert.deepEqual(result.report.mentions, []);
  assert.deepEqual(result.scores, []);
});

test('Explicit Benchmark wins over a task/category column and retains the metric and lower-is-better indicator', () => {
  const result = extractCard(
    card,
    `## Evaluation
| Task | Benchmark | Metric | Atlas-5 |
| --- | --- | --- | --- |
| Coding | Terminal-Bench | Failure rate ↓ | 9.1% |
| Reasoning | HLE | acc ↑ | 71% |
`,
    catalog,
  );
  assert.deepEqual(
    result.scores.map((s) => [s.benchmark, s.metric, s.lower]),
    [
      ['terminal_bench', 'Failure rate ↓', true],
      ['hle', 'acc ↑', false],
    ],
  );
});

test('A single-model score table and a transposed model-row table keep only attributable results', () => {
  const result = extractCard(
    card,
    `## Evaluation
| Category | Benchmark | Score | Notes |
| --- | --- | --- | --- |
| Coding | Terminal-Bench | 88 | no tools |
| Math | HLE | 50 | max effort |

| Model | Size | HLE (with tools) | Terminal-Bench 4.1 | Unidentified price |
| --- | --- | --- | --- | --- |
| Atlas-5 (max) | 5 | 77 | 38 | 12 |
| Some other model | 50 | 90 | 71 | 16 |
`,
    catalog,
  );
  assert.equal(result.scores.length, 4);
  assert.deepEqual(
    result.scores.map((s) => [s.benchmark, s.value]),
    [
      ['terminal_bench', 88],
      ['hle', 50],
      ['hle', 77],
      ['terminal_bench', 38],
    ],
  );
  assert.ok(result.scores[0].protocol.includes('no tools'));
  assert.equal(result.report.mentions.length, 2);
});

test('Reference import preserves mention and score counts, tracker flags, provenance and metric direction', () => {
  const cards: RadarCards = {
    schema_version: 1,
    benchmarks: Array.from({ length: 463 }, (_, n) => ({
      id: 'b' + n,
      name: 'Benchmark ' + n,
      domain: 'reasoning',
    })),
    model_cards: Array.from({ length: 121 }, (_, n) => ({
      id: 'r' + n,
      organization: 'Lab',
      model: 'Model',
      published: '2026-01-01',
      url: 'https://example.org/report/' + n,
      document_type: 'model_card',
      compiled_from: n === 0 ? 'https://example.org/tracker' : undefined,
      tracker_benchmarks: n === 0 ? ['b0'] : [],
      benchmarks: Array.from({ length: n < 119 ? 16 : n === 119 ? 15 : 0 }, (_, i) => 'b' + i),
    })),
    source_documents: [],
  };
  const scores: RadarScores = {
    schema_version: 1,
    benchmarks: [{ benchmark_id: 'b0', metric: 'error', direction: 'lower_is_better', unit: 'percent' }],
    results: Array.from({ length: 931 }, (_, i) => ({
      benchmark_id: 'b0',
      instrument: 'split-v1',
      protocol: i === 1 ? 'unknown setup' : '3 runs; fixed context; no tools',
      model: 'M' + i,
      organization: 'Lab',
      source_id: 'r0',
      reported_at: '2026-01-01',
      value: i / 100,
      read_from: 'table',
      measurement_kind: 'benchmark_publisher_run',
    })),
  };
  const batch = normalizeRadar(cards, scores);
  assert.equal(batch.benchmarks.length, 463);
  assert.equal(batch.reports!.length, 121);
  assert.equal(batch.reports!.flatMap((report) => report.mentions).length, 1919);
  assert.equal(batch.scores.length, 931);
  assert.equal(batch.reports![0].status, 'reference');
  assert.equal(batch.reports![0].mentions[0].tracker, true);
  assert.equal(batch.reports![0].compiledFrom, 'https://example.org/tracker');
  assert.equal(batch.scores[0].url, cards.model_cards[0].url);
  assert.equal(batch.scores[0].version, 'split-v1');
  assert.equal(batch.scores[0].lower, true);
  assert.equal(batch.scores[0].comparable, true);
  assert.equal(batch.scores[1].comparable, false);
  assert.ok(batch.scores.every((s) => s.noExport));
  scores.results[0].source_id = 'missing';
  assert.throws(() => normalizeRadar(cards, scores), /Incomplete score input/);
});
