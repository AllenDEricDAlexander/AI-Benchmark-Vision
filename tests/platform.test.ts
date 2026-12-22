import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { unzipSync } from 'fflate';
import { buildDatabase, validatePack, type Pack, type SnapshotSource, sha } from '../src/collect/database';
import { writeExports } from '../src/collect/export';
import { statistics, full, baseline } from '../src/lib/stats';
import type { Benchmark, DocumentRow } from '../src/lib/types';

const bs = ['a', 'b', 'c', 'd'].map(
  (id) =>
    ({
      id,
      name: id,
      domain: 'general',
      category: '其他',
      aliases: '',
      count: 0,
      sources: [],
      scored: [],
    }) satisfies Benchmark,
);
const doc = (id: string, lab: string, published: string, items: string[]): DocumentRow => ({
  id,
  lab,
  published,
  items,
  model: id,
  url: 'https://example.com/',
  source: 'test',
  kind: 'model_card',
  basis: '',
  status: 'reference',
  tracker: [],
  compiled_from: '',
});

test('report adoption de-duplicates mentions, retains reports without matches, ties skip rank and empty periods are not zeroes', () => {
  const rows = [
    doc('1', 'X', '2024-01-01', ['a', 'a', 'b', 'c']),
    doc('2', 'X', '2026-04-05', ['a', 'b']),
    doc('3', 'Y', '2026-04-06', []),
  ];
  const result = statistics(bs, rows, full, baseline, 'quarter', false);
  assert.deepEqual(
    result.sorted.map((r) => r.rank),
    [1, 1, 3, null],
  );
  assert.deepEqual(
    result.sorted.map((r) => r.n),
    [2, 2, 1, 0],
  );
  assert.equal(result.sorted[0].rate, (2 / 3) * 100);
  assert.equal(result.sorted[2].series[9], 0);
  assert.equal(result.sorted[2].series[3], null);
  assert.equal(result.sorted[2].oldRank, 1);
  const shared = statistics(bs, rows, { from: '2026-01-01', to: '2026-05-01' }, baseline, 'year', true);
  assert.equal(shared.now.length, 1);
  assert.equal(shared.sorted[0].rate, 100);
});

const source = (id: string, policy: 'local' | 'open'): SnapshotSource => {
  const common = {
    benchmark: 'x',
    metric: 'Quality',
    unit: '%',
    protocol: 'protocol-1',
    url: 'https://example.com/' + id,
    comparable: true,
  };
  const data = {
    benchmarks: [{ id: 'x', name: id, domain: 'coding' }],
    scores: [
      { ...common, model: id, value: 0 },
      { ...common, model: 'restricted', noExport: true, value: 17 },
      { ...common, model: '=formula', value: 19, protocol: 'protocol-2' },
    ],
  };
  return {
    source: {
      id,
      name: id,
      license: 'test',
      url: common.url,
      author: 'By ' + id,
      terms: common.url,
      policy,
      description: 'test',
      collect: async () => data,
    },
    pack: { at: '2026-01-01', artifacts: [], digest: sha(JSON.stringify(data)), data },
  };
};
test('public release rebuilt independently, excludes restricted metadata and rows, preserves zeroes, separates protocols and ships attribution', () => {
  const dir = mkdtempSync(join(tmpdir(), 'abv-test-'));
  try {
    const entries = [source('private-source', 'local'), source('exportable', 'open')];
    const file = dir + '/open.sqlite';
    buildDatabase(file, entries, true, '2026-01-02');
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      assert.equal(db.prepare('select count(*) n from protocols').get()?.n, 2);
      assert.equal(db.prepare('select min(value) n from scores').get()?.n, 0);
      assert.equal(db.prepare('select name from benchmarks').get()?.name, 'exportable');
      assert.equal(db.prepare('select count(*) n from scores').get()?.n, 2);
      assert.equal(db.prepare('select count(*) n from sources').get()?.n, 1);
    } finally {
      db.close();
    }
    writeExports(dir);
    for (const name of ['open.sqlite', 'SOURCES.json', 'NOTICE.txt', 'scores.csv', 'scores.jsonl']) {
      const text = readFileSync(dir + '/' + name, 'utf8');
      assert(!text.includes('private-source'));
      assert(!text.includes('restricted'));
      assert(text.includes('By exportable'));
    }
    assert(readFileSync(dir + '/scores.csv', 'utf8').includes("'=formula"));
    const manifest = JSON.parse(readFileSync(dir + '/SOURCES.json', 'utf8'));
    for (const f of manifest.files) assert.equal(f.sha256, sha(readFileSync(dir + '/' + f.name)));
    const packed = unzipSync(readFileSync(dir + '/benchmark-vision-open.zip'));
    assert.deepEqual(Object.keys(packed).sort(), [
      'NOTICE.txt',
      'SOURCES.json',
      'open.sqlite',
      'scores.csv',
      'scores.jsonl',
    ]);
    for (const [name, content] of Object.entries(packed))
      assert.deepEqual(Buffer.from(content), readFileSync(dir + '/' + name));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test('malformed input never becomes an active source', () => {
  const { source: s, pack } = source('invalid', 'local');
  const p = pack as Pack;
  p.data.scores[0].value = Infinity;
  assert.throws(() => validatePack(s, p), /Invalid score/);
  p.data.scores[0].value = 0;
  p.data.scores[0].benchmark = 'missing';
  assert.throws(() => validatePack(s, p), /Unknown benchmark/);
});
