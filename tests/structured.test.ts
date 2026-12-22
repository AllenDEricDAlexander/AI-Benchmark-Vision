import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arenaScores } from '../src/collect/structured/arena';
import { epochScores, epoch } from '../src/collect/structured/epoch';
import { openLLMScores, openLLM } from '../src/collect/structured/open-llm';
import { mtebScores, parseMtebResult } from '../src/collect/structured/mteb';
import { mtebViewerScore } from '../src/collect/structured/mteb-viewer';
import { asNumber } from '../src/collect/structured/common';

test('Arena keeps official score type, original rank, date, category and confidence bounds', () => {
  const entry = {
    model_name: 'test-model',
    organization: 'test-org',
    leaderboard_publish_date: '2026-11-01',
    category: 'overall',
    rank: 1n,
  };
  const scores = [
    ...arenaScores('text', [
      { ...entry, rating: 1100.1, rating_lower: 1090, rating_upper: 1110, vote_count: 500 },
    ]),
    ...arenaScores('agent', [{ ...entry, score: 0.34, score_ci_lower: 0.3, session_count: 50 }]),
    ...arenaScores('agent_capability', [{ ...entry, index_score: 1250, raw_score: 0.8 }]),
  ];
  assert.deepEqual(
    scores.map((s) => s.metric),
    ['Arena Score', 'IPS score', 'Agent Index Score'],
  );
  assert.deepEqual(
    scores.map((s) => s.value),
    [1100.1, 0.34, 1250],
  );
  assert.equal(scores[0].sourceRank, 1);
  assert.equal(scores[0].benchmark, 'chatbot_arena');
  assert.match(scores[0].protocol, /overall.*2026-11-01/);
  assert.match(scores[0].notes!, /CI lower: 1090.*Votes: 500/);
  assert.match(scores[2].notes!, /Raw signal score: 0.8/);
  assert.throws(() => arenaScores('text', [{ ...entry, rating: null }]), /Invalid Arena/);
});

test('Epoch distinguishes internal versions and rejects duplicate runs or invalid score scale', () => {
  const task = { file: 'example', id: 'example', name: 'Example', domain: 'math' };
  const row = {
    'Model version': 'test-model_high',
    mean_score: '0',
    'Started at': '2026-11-02T05:20:12.000Z',
    id: 'r1',
    'Log viewer': 'https://example.com/not-epoch',
    Logs: 'private-url',
  };
  const parsed = epochScores(task, [row]);
  assert.equal(parsed[0].value, 0);
  assert.equal(parsed[0].reported, '2026-11-02');
  assert.equal(parsed[0].url, epoch.url);
  assert.doesNotMatch(parsed[0].notes!, /private-url/);
  assert.throws(() => epochScores(task, [row, row]), /duplicate/);
  assert.throws(() => epochScores(task, [{ ...row, mean_score: '2' }]), /score scale/);
  const loss = epochScores({ ...task, metric: 'Mean centipawn loss', unit: 'centipawns', lower: true }, [
    { ...row, mean_score: '120.5' },
  ]);
  assert.equal(loss[0].lower, true);
  assert.equal(loss[0].value, 120.5);
});

test('Open LLM archive keeps raw score and inference settings and does not imply data license', () => {
  const row = {
    fullname: 'user/model',
    Precision: 'bfloat16',
    eval_name: 'eval-1',
    'Model sha': 'abc',
    'Hub License': 'apache-2.0',
    'Submission Date': '2025-01-01',
    'Chat Template': true,
    Flagged: true,
    'IFEval Raw': 0.42,
    IFEval: 42,
  };
  const scores = openLLMScores([row]);
  assert.equal(scores.length, 1);
  assert.equal(scores[0].value, 0.42);
  assert.equal(scores[0].kind, 'archive');
  assert.equal(scores[0].comparable, false);
  assert.match(scores[0].protocol, /precision=bfloat16.*chat_template=true/);
  assert.match(scores[0].notes!, /Model revision: abc/);
  assert.equal(openLLM.policy, 'local');
  assert.throws(() => openLLMScores([{ ...row, 'IFEval Raw': 42 }]), /Unexpected Open LLM raw value/);
});

test('MTEB test subset preserves dataset/model revisions, language and main score', () => {
  const result = {
    dataset_revision: 'data-rev',
    mteb_version: '1.20',
    scores: {
      test: [{ main_score: 0.71, hf_subset: 'en', languages: ['eng-Latn'] }],
      dev: [{ main_score: 0.92, hf_subset: 'en', languages: ['eng-Latn'] }],
    },
  };
  const task = { id: 'mteb_arguana', name: 'ArguAna', domain: 'retrieval' };
  const scores = mtebScores(task, 'owner__model', 'results/owner__model/model-rev/ArguAna.json', result);
  assert.equal(scores.length, 1);
  assert.equal(scores[0].value, 0.71);
  assert.equal(scores[0].version, 'data-rev');
  assert.equal(scores[0].comparable, true);
  assert.match(scores[0].protocol, /test.*en.*eng-Latn.*1.20/);
  assert.match(scores[0].notes!, /Model revision: model-rev/);
  assert.equal(
    mtebScores(task, 'owner__model', 'results/owner__model/model-rev/ArguAna.json', {
      ...result,
      dataset_revision: undefined,
    })[0].comparable,
    false,
  );
  assert.throws(
    () =>
      mtebScores(task, 'owner__model', 'results/owner__model/model-rev/ArguAna.json', {
        scores: { test: [{ main_score: null }] },
      }),
    /main_score missing/,
  );
});

test('Numeric normalization preserves zero and rejects empty or nonfinite values', () => {
  assert.equal(asNumber(0), 0);
  assert.equal(asNumber('0'), 0);
  for (const value of [null, undefined, '', false, NaN, Infinity]) assert.equal(asNumber(value), undefined);
});

test('MTEB Python JSON accepts undefined secondary statistics and retains literal string values', () => {
  const parsed = parseMtebResult(
    '{"dataset_revision":"NaN, Infinity}","scores":{"test":[{"main_score":0.23,"secondary":NaN,"infinite":-Infinity}]}}',
  );
  assert.equal(parsed.dataset_revision, 'NaN, Infinity}');
  assert.deepEqual(parsed.scores!.test, [{ main_score: 0.23, secondary: null, infinite: null }]);
  const task = { id: 'mteb_nfcorpus', name: 'NFCorpus', domain: 'retrieval' };
  const legacy = mtebScores(task, 'owner__model', 'results/owner__model/revision/NFCorpus.json', {
    mteb_dataset_name: 'NFCorpus',
    test: { ndcg_at_10: 0.32 },
  });
  assert.equal(legacy[0].value, 0.32);
  assert.equal(legacy[0].comparable, false);
});

test('MTEB viewer requires public test aggregate and keeps training overlap evidence', () => {
  const row = {
    model_name: 'test/model',
    score: 0.72,
    task_name: 'ArguAna',
    split: 'test',
    is_public: true,
    subset: 'default',
    language: ['eng-Latn'],
    model_revision: 'rev1',
    trained_on: true,
  };
  const score = mtebViewerScore('ArguAna', 'mteb_arguana', row, 42, 'table-rev');
  assert.equal(score.value, 0.72);
  assert.equal(score.comparable, false);
  assert.match(score.notes!, /Trained on benchmark: true/);
  assert.match(score.url, /row=42/);
  assert.throws(
    () => mtebViewerScore('ArguAna', 'mteb_arguana', { ...row, is_public: false }, 42, 'table-rev'),
    /non-public/,
  );
});
