import assert from 'node:assert/strict';
import { test } from 'node:test';
import XLSX from 'xlsx';

import { sources } from '../src/collect/official';
import { parseAider } from '../src/collect/official/aider';
import { parseHle } from '../src/collect/official/hle';
import { parseLiveCodeBench } from '../src/collect/official/livecodebench';
import { parseOSWorldV2, parseOSWorldWorkbook } from '../src/collect/official/osworld';
import { parseSaturation } from '../src/collect/official/saturation';
import { parseSweBench } from '../src/collect/official/swebench';
import { parseTerminalPage } from '../src/collect/official/terminal';

test('SWE-bench tracks subsets and exact model IDs, and retains unverified submissions', () => {
  const common = {
    name: 'Example Agent + Model',
    model_display: 'Model',
    model_org: 'Example',
    folder: 'submission-1',
    agent: 'mini',
    'mini-swe-agent_version': '1.2.3',
    reasoning_effort: 'low',
    tags: ['Model: model-v1', 'System: Attempts - 1'],
    resolved: 42.5,
    checked: true,
    date: '2025-09-16',
  };
  const batch = parseSweBench({
    leaderboards: [
      { name: 'Verified', results: [common] },
      {
        name: 'Multimodal',
        results: [{ ...common, checked: false, tags: ['Model: model-v1', 'Model: model-v2'] }],
      },
    ],
  });
  assert.deepEqual(
    batch.scores.map((s) => s.benchmark),
    ['swe_bench_verified', 'swe_bench_multimodal'],
  );
  assert.equal(batch.scores[0].model, 'model-v1');
  assert.equal(batch.scores[0].comparable, true);
  assert.equal(batch.scores[1].model, 'model-v1 + model-v2');
  assert.equal(batch.scores[1].verified, false);
  assert.equal(batch.scores[1].comparable, false);
  assert.throws(
    () => parseSweBench({ leaderboards: [{ name: 'Verified', results: [{ ...common, resolved: 101 }] }] }),
    /Invalid numerical value/,
  );
});

test('Aider separates one-pass and cumulative two-pass metrics and rejects malformed rates', () => {
  const run = {
    dirname: 'aider-run-1',
    model: 'example',
    test_cases: 225,
    edit_format: 'diff',
    versions: '1.2.3',
    commit_hash: 'abc',
    pass_rate_1: 44,
    pass_rate_2: 60,
    date: '2025-03-10',
  };
  const scores = parseAider(
    [run, { ...run, dirname: 'run-2', pass_rate_1: 0, pass_rate_2: null }],
    'polyglot',
  );
  assert.equal(scores.length, 3);
  assert.notEqual(scores[0].metric, scores[1].metric);
  assert.equal(scores[2].value, 0);
  assert.equal(scores[1].reported, '2025-03-10');
  assert.throws(() => parseAider([{ ...run, pass_rate_1: 'bad' }], 'polyglot'), /Invalid numerical value/);
});

test('LiveCodeBench computes mean for identical item sets, excludes -1 CoT sentinel and identifies repeated rows', () => {
  const time = Date.parse('2025-01-01');
  const item = (model: string, id: number, a: number, b: number) => ({
    model,
    date: time,
    question_id: id,
    sample_id: `sample-${id}`,
    'Pass@1': a,
    'Pass@1-COT': b,
  });
  const data = {
    models: [
      { model_repr: 'A', model_name: 'org/a' },
      { model_repr: 'B', model_name: 'org/b' },
    ],
    performances: [item('A', 1, 0, 60), item('A', 2, 100, 80), item('B', 1, 20, -1), item('B', 2, 40, -1)],
  };
  const scores = parseLiveCodeBench(data, 'execution');
  assert.equal(scores.length, 3);
  assert.equal(scores.find((x) => x.model === 'A' && x.metric === 'Pass@1')?.value, 50);
  assert.equal(scores.find((x) => x.model === 'A' && x.metric === 'Pass@1 (CoT)')?.value, 70);
  assert.equal(
    scores.find((x) => x.model === 'B' && x.metric === 'Pass@1 (CoT)'),
    undefined,
  );
  assert.equal(
    scores.find((x) => x.model === 'A' && x.metric === 'Pass@1')?.protocol,
    scores.find((x) => x.model === 'B' && x.metric === 'Pass@1')?.protocol,
  );
  const duplicates = parseLiveCodeBench(
    { ...data, performances: [item('A', 1, 10, 20), item('A', 1, 40, 50)] },
    'execution',
  );
  assert.ok(duplicates.every((x) => !x.comparable));
});

test('OSWorld preserves approximate values distinctly and never turns work in progress into zero', () => {
  const b = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    b,
    XLSX.utils.json_to_sheet([
      { Model: 'OS-1', Score: '~ 28', Date: 'Oct 12, 2024' },
      { Model: 'OS-2', Score: 0 },
      { Model: 'OS-3', Score: '🚧' },
    ]),
    'Screenshot',
  );
  const bytes = XLSX.write(b, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  const scores = parseOSWorldWorkbook(bytes, false);
  assert.equal(scores.length, 2);
  assert.equal(scores[0].metric, 'Success rate (approximate)');
  assert.equal(scores[0].reported, '2024-10-12');
  assert.equal(scores[1].value, 0);
  assert.equal(scores[0].verified, false);
});

test('OSWorld 2.0 versions, binary and partial metrics, scope, and tool settings remain separate', () => {
  const run = {
    model: 'A',
    stepBudget: 500,
    binaryAccuracy: 22,
    partialScore: 44,
    reasoning: 'medium',
    toolSetting: 'standard',
    modelType: 'e2e',
    official: true,
  };
  const batch = parseOSWorldV2({
    defaultResultReleaseVersion: 'v2026.06.24',
    defaultResultDatasetScope: 'full',
    results: [run, { ...run, releaseVersion: 'v2.1', datasetScope: 'offline', official: false }],
  });
  assert.equal(batch.scores.length, 4);
  assert.equal(batch.scores[0].metric, 'Binary accuracy');
  assert.equal(batch.scores[1].metric, 'Partial score');
  assert.notEqual(batch.scores[0].protocol, batch.scores[2].protocol);
  assert.equal(batch.scores[2].comparable, false);
  assert.throws(
    () =>
      parseOSWorldV2({
        defaultResultReleaseVersion: 'v2.1',
        defaultResultDatasetScope: 'full',
        results: [{ ...run, binaryAccuracy: -1 }],
      }),
    /Invalid numerical value/,
  );
});

test('HLE parses only the quantitative results and calibration error is lower-is-better', () => {
  const html =
    '<section>Judge Model: o3-mini | Dataset Updated: April 3rd, 2025<table><thead><tr><th>Model</th><th>Accuracy</th><th>CalibrationError</th></tr></thead><tbody><tr><td>M*</td><td>13.25</td><td>75.2</td></tr></tbody></table></section>';
  const batch = parseHle(html);
  assert.equal(batch.scores.length, 2);
  assert.equal(batch.scores[0].model, 'M');
  assert.match(batch.scores[0].protocol, /Text-only subset/);
  assert.equal(batch.scores[1].lower, true);
  assert.equal(batch.scores[0].reported, undefined);
  assert.throws(() => parseHle('<html>empty</html>'), /Could not find/);
});

test('Harbor resolution rates stay percentages and pass@n fractions convert to percentages', () => {
  const board = {
    package: 'terminal-bench/terminal-bench',
    name: '4-1-0',
    title: 'Terminal-Bench 4.1',
    version: '4.1',
    url: 'https://www.tbench.ai/',
  };
  const input = {
    leaderboard: { package: board.package, name: board.name, title: board.title },
    pagination: { page: 1, total_pages: 1, total: 1 },
    rows: [
      {
        id: 'public-entry',
        rank: 1,
        status: 'display',
        metadata: {
          model_display: { label: 'Model' },
          agent_display: { label: 'Agent' },
          reasoning_effort: 'high',
          date: '2026-11-03',
        },
        metrics: {
          accuracy: 61.2,
          n_trials: 330,
          pass_at_2: 0.7,
          pass_at_3: 0.8,
          pass_at_4: 0.85,
          pass_at_5: 0.91,
        },
      },
    ],
  };
  const result = parseTerminalPage(input, board);
  assert.deepEqual(
    result.scores.map((x) => x.value),
    [61.2, 70, 80, 85, 91],
  );
  assert.equal(result.scores[0].sourceRank, 1);
  assert.equal(result.scores[1].sourceRank, undefined);
  assert.throws(
    () => parseTerminalPage(input, { ...board, name: 'unrelated' }),
    /Unexpected Harbor leaderboard/,
  );
});

test('study aggregates can be published under the study license while original scores are marked noExport', () => {
  const columns = [
    'ID',
    'Name',
    'Metric',
    'Saturation Index',
    'Mean (top-5 models)',
    'top5_models_extracted',
    'top model 1',
    'Saturation Time Metadata\n(Top-Performing five Models: Performance and Rankings) ',
  ];
  const values = [
    '1',
    'Math (math 500)',
    'Accuracy',
    '.91',
    '98.58',
    'o3: 99.2',
    '99.2',
    'source: https://example.test/paper',
  ];
  const csv = [columns, values]
    .map((row) => row.map((s) => `"${s.replaceAll('"', '""')}"`).join(','))
    .join('\n');
  const batch = parseSaturation(csv);
  assert.equal(batch.benchmarks[0].id, 'math_500');
  assert.equal(batch.scores.length, 3);
  assert.equal(batch.scores.find((s) => s.model === 'o3')?.noExport, true);
  assert.equal(batch.scores.find((s) => s.metric === 'Saturation index')?.value, 0.91);
  assert.ok(batch.scores.filter((s) => !s.noExport).every((s) => !s.comparable));
  for (const id of ['aider_official', 'benchmark_saturation']) {
    const source = sources.find((s) => s.id === id)!;
    assert.equal(source.policy, 'open');
    assert.ok(source.notice && source.notice.length > 1000);
  }
});
