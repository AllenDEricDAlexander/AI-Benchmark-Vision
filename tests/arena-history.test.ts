import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arenaHistory, monthlyHistoryScores, monthlyOverall } from '../src/collect/structured/arena-history';
import type { Row } from '../src/collect/structured/common';

function ranking(model: string, date: string, rank: number, rating: number, extra: Row = {}) {
  return {
    model_name: model,
    leaderboard_publish_date: date,
    rank,
    rating,
    organization: 'sample-lab',
    category: 'overall',
    vote_count: 100,
    rating_lower: rating - 5,
    rating_upper: rating + 5,
    ...extra,
  };
}

test('Monthly history keeps the complete final overall publication and excludes the latest month', () => {
  const rows = [
    ranking('gpt-x', '2025-05-25', 1, 1450, { sourceRow: 18 }),
    ranking('claude-x', '2025-05-25', 2, 1400, { sourceRow: 19 }),
    ranking('gpt-x', '2025-04-29', 1, 1390),
    ranking('stale-model', '2025-05-10', 1, 1500),
    ranking('other-category', '2025-05-30', 1, 2000, { category: 'coding' }),
    ranking('latest-model', '2025-07-01', 1, 1550),
  ];
  const history = monthlyOverall(rows, '2025-07-01', '2025-07');
  assert.deepEqual(
    history.months.map((m) => [m.month, m.date, m.rows.length]),
    [
      ['2025-04', '2025-04-29', 1],
      ['2025-05', '2025-05-25', 2],
    ],
  );
  assert.deepEqual(history.absent, ['2025-06']);
  assert.equal(history.cutoff, '2025-07');
  const scores = monthlyHistoryScores(history.months, 'sample-revision');
  assert.deepEqual(
    scores.map((s) => s.model),
    ['gpt-x', 'gpt-x', 'claude-x'],
  );
  assert.equal(scores[1].benchmark, 'chatbot_arena');
  assert.equal(scores[1].kind, 'preference');
  assert.equal(scores[1].metric, 'Arena Score');
  assert.equal(scores[1].unit, 'points');
  assert.equal(scores[1].reported, '2025-05-25');
  assert.equal(scores[1].version, '2025-05-25');
  assert.equal(scores[1].protocol, 'Arena text / overall / 2025-05-25');
  assert.equal(scores[1].sourceRank, 1);
  assert.equal(scores[1].value, 1450);
  assert.match(scores[1].url, /\/full\?row=18$/);
  assert.match(scores[1].notes!, /CI lower: 1445/);
  assert.equal(scores[2].organization, 'sample-lab');
  assert.equal(arenaHistory.policy, 'open');
});

test('A stale latest split still excludes its own published month', () => {
  const history = monthlyOverall(
    [ranking('a', '2025-04-02', 1, 1300), ranking('a', '2025-05-20', 1, 1310)],
    '2025-05-20',
    '2025-06',
  );
  assert.deepEqual(
    history.months.map((m) => m.month),
    ['2025-04'],
  );
});

test('Invalid or ambiguous archive records fail validation', () => {
  assert.throws(
    () => monthlyOverall([ranking('a', '2025-02-31', 1, 1000)], '2025-04-01', '2025-04'),
    /invalid Arena publication date/,
  );
  assert.throws(
    () => monthlyOverall([ranking('a', '2025-05-10', 1, 1000)], '2025-04-01', '2025-04'),
    /beyond latest/,
  );
  const history = monthlyOverall(
    [ranking('a', '2025-04-03', 1, 1300), ranking('a', '2025-04-03', 2, 1290)],
    '2025-05-01',
    '2025-05',
  );
  assert.throws(() => monthlyHistoryScores(history.months, 'revision'), /Duplicate model name/);
  assert.throws(
    () =>
      monthlyHistoryScores(
        [{ month: '2025-04', date: '2025-04-03', rows: [ranking('a', '2025-04-02', 1, 1290)] }],
        'revision',
      ),
    /Incomplete or mixed/,
  );
});
