import assert from 'node:assert/strict';
import { test } from 'node:test';
import { epochScores } from '../src/collect/structured/epoch';
import {
  calendarPeriods,
  groupChoices,
  identify,
  makeTimeline,
  periodOf,
  seriesRows,
  switchGroups,
  type TimedScore,
} from '../src/lib/trends';

function score(
  id: number,
  model: string,
  value: number,
  date = '2025-08-07',
  organization = 'OpenAI',
): TimedScore {
  return {
    id,
    model,
    value,
    date,
    organization,
    url: 'https://example.org/',
    released: date,
    reported: null,
    source: 'test',
  };
}

const options = { keys: ['GPT'], group: 'family', grain: 'day', aggregation: 'best', lower: false } as const;
const timeline = (input: TimedScore[], changes: Partial<Parameters<typeof makeTimeline>[1]> = {}) =>
  makeTimeline(seriesRows(input), { ...options, keys: ['GPT'], ...changes });

test('release dates come from Epoch fields, not from evaluation times or model name suffixes', () => {
  const results = epochScores({ file: 'example', id: 'x', name: 'x', domain: 'test' }, [
    {
      id: 'r1',
      'Model version': 'gpt-5-2025-08-07_high',
      'Release date': '2025-08-07',
      'Started at': '2025-10-29T10:00:00Z',
      mean_score: 0.86,
    },
    {
      id: 'r2',
      'Model version': 'gpt-5-2025-08-07_medium',
      'Started at': '2025-08-08T00:00:00Z',
      mean_score: 0.84,
    },
  ]);
  assert.equal(results[0].modelReleased, '2025-08-07');
  assert.equal(results[0].reported, '2025-10-29');
  assert.equal(results[1].modelReleased, undefined);
  assert.equal(results[1].reported, '2025-08-08');
});

test('series respect model boundaries, upstream vendors, namespaces and reasoning labels', () => {
  for (const name of [
    'gpt-4-0613',
    'GPT-4o',
    'OpenAI/gpt-4.1-mini',
    'gpt-5-nano-2025-08-07_low',
    'ChatGPT-4o-latest',
  ])
    assert.equal(identify(name, 'OpenAI').family, 'GPT');
  assert.equal(identify('gpt-5 (Max)', 'OpenAI').config, 'max');
  assert.equal(identify('GPT-5.1 (xhigh)', 'OpenAI').version, 'gpt-5.1');
  assert.equal(identify('gpt-oss-20b_high', 'OpenAI').family, 'GPT-OSS');
  assert.equal(identify('o3-mini', 'OpenAI').family, 'o 系列');
  assert.notEqual(identify('gpt4all-13b-snoozy', '').family, 'GPT');
  assert.notEqual(identify('gpt-5', 'Different provider').family, 'GPT');
  assert.notEqual(identify('Agent S3 w/ GPT-5', 'Simular').family, 'GPT');
  assert.equal(identify('Opus 4.1', 'Anthropic').family, 'Claude');
  assert.equal(identify('DeepSeek-R1-Distill-Qwen-7B', 'deepseek-ai').family, 'DeepSeek');
  assert.equal(identify('Gemini-2.5-Pro', 'Google DeepMind').vendor, 'Google');
  assert.equal(identify('Qwen/Qwen3-8B', '').vendor, 'Alibaba');
  assert.equal(identify('test', '').vendor, '厂商未知');
});

test('a day with one version retains a single real zero, missing or invalid data has no point', () => {
  const [line] = timeline([
    score(1, 'GPT-4', 0),
    score(2, 'GPT-4o', 85, '2025-02-29'),
    score(3, 'GPT-5', Infinity),
    score(4, 'GPT-3', 6, ''),
  ]);
  assert.equal(line.points.length, 1);
  assert.equal(line.points[0].value, 0);
  assert.equal(line.points[0].models.length, 1);
  assert.deepEqual(timeline([])[0].points, []);
});

test('the best run represents a model and a period average weights each distinct model once', () => {
  const input = [
    score(1, 'gpt-5_high', 90),
    score(2, 'gpt-5_medium', 80),
    score(3, 'gpt-5_low', 72),
    score(4, 'gpt-5-mini_low', 60),
    score(5, 'gpt-5-nano', 30),
    score(6, 'gpt-4o', 95, '2024-05-13'),
  ];
  const [earlier, now] = timeline(input)[0].points;
  assert.equal(earlier.value, 95);
  assert.equal(now.value, 90);
  assert.deepEqual(
    now.models.map((m) => m.samples.length),
    [3, 1, 1],
  );
  assert.equal(timeline(input, { aggregation: 'mean' })[0].points[1].value, 60);
  const [lower] = timeline(input, { lower: true });
  assert.deepEqual(
    lower.points[1].models.map((m) => m.run.value),
    [30, 60, 72],
  );
  assert.equal(lower.points[1].value, 30);
  assert.equal(timeline(input, { lower: true, aggregation: 'mean' })[0].points[1].value, 54);
});

test('vendor series include other families and switching comparisons preserves other selected manufacturers', () => {
  const data = [
    score(1, 'gpt-4o', 50),
    score(2, 'o3', 87),
    score(3, 'gpt-oss-20b', 60),
    score(4, 'claude-opus-4', 70, undefined, 'Anthropic'),
    score(5, 'x', 77, undefined, ''),
  ];
  const rows = seriesRows(data);
  assert.deepEqual(groupChoices(rows, 'vendor'), ['OpenAI', 'Anthropic']);
  assert.deepEqual(switchGroups(rows, 'family', ['GPT', 'o 系列', 'Claude']), ['OpenAI', 'Anthropic']);
  assert.deepEqual(switchGroups(rows, 'vendor', ['OpenAI', 'Anthropic']), ['GPT', 'Claude']);
  const lines = timeline(data, { group: 'vendor', keys: ['OpenAI', 'Anthropic'] });
  assert.deepEqual(
    lines.map((l) => l.points[0].value),
    [87, 70],
  );
  assert.equal(lines[0].points[0].models.length, 3);
  assert.equal(timeline(data)[0].points[0].value, 50);
});

test('each time bucket is independent and missing periods remain gaps across year boundaries', () => {
  const data = [
    score(1, 'gpt-4o-2024-05-13', 95, '2024-11-01'),
    score(2, 'gpt-4o-2024-08-06', 75, '2024-11-20'),
    score(3, 'gpt-5', 82, '2025-02-10'),
  ];
  const points = timeline(data, { grain: 'month', aggregation: 'mean' })[0].points;
  assert.deepEqual(
    points.map((p) => [p.period, p.value]),
    [
      ['2024-11', 85],
      ['2025-02', 82],
    ],
  );
  assert.deepEqual(calendarPeriods(points[0].period, points[1].period, 'month'), [
    '2024-11',
    '2024-12',
    '2025-01',
    '2025-02',
  ]);
  assert.deepEqual(calendarPeriods('2024 Q4', '2025 Q2', 'quarter'), ['2024 Q4', '2025 Q1', '2025 Q2']);
  assert.deepEqual(calendarPeriods('2024', '2026', 'year'), ['2024', '2025', '2026']);
  assert.equal(periodOf('2024-02-29', 'quarter'), '2024 Q1');
  assert.equal(periodOf('2024-12-31', 'quarter'), '2024 Q4');
});
