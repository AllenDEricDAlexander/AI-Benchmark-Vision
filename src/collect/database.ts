import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import type { Batch, Source } from './contract';
import type { Artifact } from './http';
import { groupOf } from '../lib/constants';

export type Pack = { data: Batch; artifacts: Artifact[]; at: string; digest: string };
export type SnapshotSource = { source: Source; pack?: Pack; error?: string };
export const sha = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');

const schema = `
 PRAGMA foreign_keys=ON;
 PRAGMA journal_mode=DELETE;
 CREATE TABLE sources(id TEXT PRIMARY KEY,name TEXT,author TEXT,url TEXT,license TEXT,terms TEXT,policy TEXT,description TEXT,notice TEXT,state TEXT,at TEXT,version TEXT,warnings TEXT,digest TEXT);
 CREATE TABLE artifacts(source TEXT REFERENCES sources,url TEXT,sha256 TEXT,at TEXT,bytes INTEGER);
 CREATE TABLE benchmarks(id TEXT PRIMARY KEY,name TEXT NOT NULL,domain TEXT,category TEXT,url TEXT,aliases TEXT,released TEXT,description TEXT);
 CREATE TABLE catalog(source TEXT REFERENCES sources,benchmark TEXT REFERENCES benchmarks,upstream_id TEXT,original_name TEXT,url TEXT,PRIMARY KEY(source,upstream_id));
 CREATE TABLE reports(id TEXT PRIMARY KEY,source TEXT REFERENCES sources,lab TEXT,model TEXT,published TEXT,url TEXT,kind TEXT,basis TEXT,compiled_from TEXT,status TEXT NOT NULL);
 CREATE TABLE mentions(report TEXT REFERENCES reports,benchmark TEXT REFERENCES benchmarks,tracker INTEGER,locator TEXT,PRIMARY KEY(report,benchmark));
 CREATE TABLE protocols(id TEXT PRIMARY KEY,source TEXT REFERENCES sources,benchmark TEXT REFERENCES benchmarks,version TEXT,metric TEXT,unit TEXT,lower INTEGER,name TEXT,comparable INTEGER,kind TEXT);
 CREATE TABLE scores(id INTEGER PRIMARY KEY,protocol TEXT REFERENCES protocols,model TEXT,organization TEXT,value REAL NOT NULL,reported TEXT,model_released TEXT,verified INTEGER,source_rank INTEGER,url TEXT,notes TEXT,can_export INTEGER);
 CREATE VIEW observations AS SELECT s.id,p.source,p.benchmark,p.kind,p.version,p.metric,p.unit,p.lower,p.name AS protocol,p.comparable,s.protocol AS protocol_id,s.model,s.organization,s.value,s.reported,s.model_released,s.verified,s.source_rank,s.url,s.notes,s.can_export
   FROM scores s JOIN protocols p ON p.id=s.protocol;
 CREATE TABLE metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
`;
const indexes = `
 CREATE INDEX mention_index ON mentions(benchmark,report);
 CREATE INDEX catalog_index ON catalog(benchmark,source);
 CREATE INDEX report_index ON reports(status,published,lab);
 CREATE INDEX by_group ON protocols(benchmark,source);
 CREATE INDEX by_source ON protocols(source,benchmark);
 CREATE INDEX by_score ON scores(protocol,value);
 CREATE INDEX by_model ON scores(model);
 CREATE TABLE score_counts AS SELECT p.id AS protocol,p.source,p.benchmark,count(*) AS n, count(distinct s.model) AS models FROM protocols p JOIN scores s ON p.id=s.protocol GROUP BY p.id;
 CREATE UNIQUE INDEX count_id ON score_counts(protocol);
 CREATE INDEX count_benchmark ON score_counts(benchmark,source);
 CREATE INDEX count_source ON score_counts(source);
 ANALYZE;`;
function safeLink(url?: string) {
  if (!url) return null;
  try {
    const u = new URL(url);
    return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? url : null;
  } catch {
    return null;
  }
}
function insertPack(db: DatabaseSync, source: Source, pack: Pack, open: boolean) {
  const { data } = pack;
  const createBench = db.prepare(`INSERT INTO benchmarks VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET url=coalesce(benchmarks.url,excluded.url),description=coalesce(benchmarks.description,excluded.description)`);
  const addCatalog = db.prepare('INSERT INTO catalog VALUES (?,?,?,?,?)');
  const addReport = db.prepare('INSERT INTO reports VALUES (?,?,?,?,?,?,?,?,?,?)');
  const mention = db.prepare('INSERT OR IGNORE INTO mentions VALUES (?,?,?,?)');
  const addProtocol = db.prepare('INSERT INTO protocols VALUES (?,?,?,?,?,?,?,?,?,?)');
  const addScore = db.prepare(
    'INSERT INTO scores(protocol,model,organization,value,reported,model_released,verified,source_rank,url,notes,can_export) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
  );
  const groups = new Map<string, string>();
  const ids = new Map<string, string>();
  // Source-specific IDs are authoritative. Never collapse version suffixes or fuzzy matches.
  for (const b of data.benchmarks) {
    if (!b.id || !b.name?.trim() || !b.domain)
      throw Error('Missing benchmark identity: ' + JSON.stringify(b).slice(0, 150));
    if (ids.has(b.id)) throw Error('Duplicate benchmark ID: ' + b.id);
    const id = b.id;
    ids.set(b.id, id);
    createBench.run(
      id,
      b.name.trim(),
      b.domain,
      groupOf(b.domain),
      safeLink(b.url),
      (b.aliases || []).join(' · '),
      b.released || null,
      b.description || '',
    );
    addCatalog.run(source.id, id, b.id, b.name, safeLink(b.url) || source.url);
  }
  function canonical(id: string) {
    const name = ids.get(id);
    if (!name) throw Error('Unknown benchmark: ' + id);
    return name;
  }
  for (const r of data.reports || []) {
    if (!safeLink(r.url) || !r.id || !/^\d{4}-\d{2}-\d{2}$/.test(r.published))
      throw Error('Invalid report: ' + r.id);
    addReport.run(
      r.id,
      source.id,
      r.lab,
      r.model,
      r.published,
      r.url,
      r.kind,
      r.basis || '',
      safeLink(r.compiledFrom),
      r.status || 'candidate',
    );
    for (const m of r.mentions)
      mention.run(r.id, canonical(m.benchmark), Number(!!m.tracker), m.locator || '');
  }
  for (const s of data.scores) {
    if (open && s.noExport) continue;
    if (!s.model?.trim() || !Number.isFinite(s.value) || !s.metric || !s.protocol?.trim())
      throw Error('Invalid score: ' + JSON.stringify(s).slice(0, 150));
    const fields = [
      source.id,
      canonical(s.benchmark),
      s.version || '',
      s.metric,
      s.unit,
      Number(!!s.lower),
      s.protocol,
      Number(!!s.comparable),
      s.kind || 'archive',
    ];
    const key = JSON.stringify(fields);
    let id = groups.get(key);
    if (!id) {
      id = sha(key).slice(0, 20);
      groups.set(key, id);
      addProtocol.run(id, ...fields);
    }
    const url = safeLink(s.url);
    if (!url) throw Error('Invalid score URL: ' + s.url);
    addScore.run(
      id,
      s.model,
      s.organization || '',
      s.value,
      s.reported || null,
      s.modelReleased || null,
      s.verified == null ? null : Number(s.verified),
      s.sourceRank ?? null,
      url,
      s.notes || '',
      Number(source.policy === 'open' && !s.noExport),
    );
  }
}

export function validatePack(source: Source, pack: Pack) {
  if (!pack.data.benchmarks.length) throw Error('Empty catalog');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(schema);
    db.prepare('INSERT INTO sources(id) VALUES (?)').run(source.id);
    insertPack(db, source, pack, false);
  } finally {
    db.close();
  }
}

export function buildDatabase(
  file: string,
  entries: Iterable<SnapshotSource>,
  open: boolean,
  created: string,
) {
  const db = new DatabaseSync(file);
  try {
    db.exec(schema + ' BEGIN IMMEDIATE;');
    const add = db.prepare('INSERT INTO sources VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const artifact = db.prepare('INSERT INTO artifacts VALUES (?,?,?,?,?)');
    for (const { source: s, pack, error } of entries) {
      if (open && (s.policy !== 'open' || !pack)) continue;
      const warnings = [...(pack?.data.warnings || [])];
      if (error) warnings.unshift(error);
      add.run(
        s.id,
        s.name,
        s.author,
        s.url,
        s.license,
        s.terms,
        s.policy,
        s.description,
        s.notice || '',
        !s.collect ? 'link' : error ? (pack ? 'stale' : 'failed') : 'ok',
        pack?.at || null,
        pack?.data.version || '',
        JSON.stringify(open ? [] : warnings),
        pack?.digest || null,
      );
      if (!pack) continue;
      if (!open) for (const a of pack.artifacts) artifact.run(s.id, a.url, a.sha256, a.at, a.size);
      insertPack(db, s, pack, open);
    }
    db.prepare('INSERT INTO metadata VALUES (?,?),(?,?)').run(
      'created',
      created,
      'scope',
      open ? 'open' : 'local',
    );
    db.exec(indexes + ' COMMIT;');
    if (
      db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()
    )
      throw Error('SQLite validation failed');
    return db
      .prepare(
        `SELECT (SELECT count(*) FROM benchmarks) benchmarks,(SELECT count(*) FROM scores) scores,(SELECT count(*) FROM reports) reports,(SELECT count(*) FROM mentions) mentions`,
      )
      .get();
  } finally {
    db.close();
  }
}
