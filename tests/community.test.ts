import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHfRows } from '../src/collect/community/huggingface';
import { hfBench } from '../src/collect/community/metadata';
import { parseOpenEvals } from '../src/collect/community/openevals';
import { parseEeeView } from '../src/collect/community/every-eval-ever';

const makeHF = (model: string, rank: number, extra: Record<string, unknown> = {}) => ({
  modelId: model,
  rank,
  value: 70,
  verified: false,
  lower_is_better: false,
  source: { url: 'https://example.com/' + model },
  filename: '.eval_results/benchmark.yaml',
  ...extra,
});

test('official HF directory keeps benchmark identity independent of leaderboard version', () => {
  const old = hfBench('harborframework/terminal-bench-2.0');
  const newer = hfBench('harborframework/terminal-bench-2.1');
  assert.equal(old.id, newer.id);
  const [score] = parseHfRows([makeHF('org/test', 1)], 'harborframework/terminal-bench-2.1', newer).scores;
  assert.equal(score.version, 'harborframework/terminal-bench-2.1');
  assert.equal(score.comparable, false);
  assert.equal(score.noExport, true);
});

test('HF equal scores remain deterministic when provider swaps their ordering and ranks', () => {
  const dataset = 'cais/hle';
  const bench = hfBench(dataset);
  const original = [makeHF('org/a', 1), makeHF('org/b', 2)];
  const reversed = [makeHF('org/b', 1), makeHF('org/a', 2)];
  assert.deepEqual(parseHfRows(original, dataset, bench), parseHfRows(reversed, dataset, bench));
  assert.deepEqual(
    parseHfRows(original, dataset, bench).scores.map((s) => s.sourceRank),
    [1, 1],
  );
});

test('HF distinguishes empty API and invalid rows, never treats missing score as zero', () => {
  const dataset = 'Idavidrein/gpqa';
  const bench = hfBench(dataset);
  const out = parseHfRows(
    [
      makeHF('model-a', 1, { notes: 'GPQA Diamond, all 198 items', verified: true }),
      makeHF('model-b', 2, { source: null, filename: '.eval_results/gpqa.yaml' }),
      makeHF('model-c', 3, { value: null }),
      makeHF('model-d', 4, { value: 0 }),
      makeHF('model-e', 5, { value: Infinity }),
      makeHF('model-f', 6, { source: { url: 'javascript:alert(1)' } }),
      makeHF('model-g', 7, { source: { url: 'https://name:secret@example.com/result' } }),
    ],
    dataset,
    bench,
  );
  assert.equal(out.invalid, 2);
  assert.equal(out.additional[0].id, 'gpqa_diamond');
  assert.equal(out.scores.find((s) => s.model === 'model-a')?.benchmark, 'gpqa_diamond');
  assert.equal(out.scores.find((s) => s.model === 'model-a')?.verified, true);
  assert.equal(out.scores.find((s) => s.model === 'model-b')?.benchmark, 'gpqa');
  assert.equal(
    out.scores.find((s) => s.model === 'model-b')?.url,
    'https://huggingface.co/datasets/Idavidrein/gpqa',
  );
  assert.equal(out.scores.find((s) => s.model === 'model-d')?.value, 0);
  assert.equal(
    out.scores.find((s) => s.model === 'model-f')?.url,
    'https://huggingface.co/datasets/Idavidrein/gpqa',
  );
  assert.equal(
    out.scores.find((s) => s.model === 'model-g')?.url,
    'https://huggingface.co/datasets/Idavidrein/gpqa',
  );
  assert.deepEqual(parseHfRows([], dataset, bench), { scores: [], additional: [], invalid: 0 });
  assert.throws(() => parseHfRows({ error: 'service unavailable' }, dataset, bench));
});

test('OpenEvals unpivots individual scores and excludes aggregate score and nulls', () => {
  const batch = parseOpenEvals(
    [
      {
        model_name: 'test/Model',
        provider: 'test',
        aggregate_score: 90,
        gsm8k_score: 80,
        aime2026_score: null,
        hle_score: 0,
        terminalBench_score: 1,
      },
    ],
    'a'.repeat(40),
  );
  assert.equal(batch.scores.length, 3);
  assert.deepEqual(batch.scores.map((s) => s.benchmark).sort(), ['gsm8k', 'hle', 'terminal_bench']);
  assert.ok(batch.scores.every((s) => !s.comparable && s.noExport));
  assert.equal(batch.scores.find((s) => s.benchmark === 'hle')?.value, 0);
});

test('EEE retains zero and fractional raw scores, separate protocols, and exact deduplication', () => {
  const first = {
    evaluation_id: 'swebenchpro/model/run',
    dataset_name: 'swebenchpro',
    evaluation_name: 'Harbor accuracy with budget S',
    model_id: 'org/model',
    model_developer: 'org',
    source_name: 'Independent benchmark',
    metric_name: 'Accuracy',
    metric_id: 'accuracy',
    metric_unit: 'proportion',
    score: '0',
    lower_is_better: false,
    eval_library_name: 'harbor',
    eval_library_version: '2.1',
  };
  const other = {
    ...first,
    evaluation_id: 'swebenchpro/model/other',
    evaluation_name: 'Harbor accuracy with budget L',
    score: '0.6296',
  };
  const malformed = { ...first, score: 'not-a-number' };
  const parsed = parseEeeView([first, first, other, malformed], 'swebenchpro', 'b'.repeat(40));
  assert.equal(parsed.benchmarks.length, 1);
  assert.equal(parsed.scores.length, 2);
  assert.equal(parsed.duplicates, 1);
  assert.equal(parsed.invalid, 1);
  assert.equal(parsed.benchmarks[0].id, 'swe_bench_pro');
  assert.equal(parsed.scores[0].value, 0);
  assert.equal(parsed.scores[1].value, 0.6296);
  assert.equal(parsed.scores[1].unit, 'proportion');
  assert.notEqual(parsed.scores[0].protocol, parsed.scores[1].protocol);
  assert.ok(parsed.scores.every((s) => !s.comparable && s.noExport));
});
