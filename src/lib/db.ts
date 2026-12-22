import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core';
import { sql, type SQL } from 'drizzle-orm';
import { current, root } from './paths';
import type {
  Boot,
  Benchmark,
  DocumentRow,
  SourceInfo,
  Scores,
  Group,
  Result,
  Details,
  Comparison,
} from './types';

const dialect = new SQLiteSyncDialect();
export function read<T>(work: (all: <R>(q: SQL) => R[], dir: string) => T) {
  const dir = current();
  const db = new DatabaseSync(dir + (process.env.VISION_PUBLIC === '1' ? '/open.sqlite' : '/local.sqlite'), {
    readOnly: true,
  });
  try {
    return work(<R>(query: SQL) => {
      const { sql: queryText, params } = dialect.sqlToQuery(query);
      // node:sqlite rows have a null prototype, which React Server Components reject.
      return db
        .prepare(queryText)
        .all(...(params as (string | number | null)[]))
        .map((row) => ({ ...row })) as R[];
    }, dir);
  } finally {
    db.close();
  }
}

type Count = { n: number };
let memo: { key: string; boot: Boot } | undefined;
export function getBoot() {
  if (!existsSync(root + '/current')) return null;
  const key = current() + '-' + process.env.VISION_PUBLIC;
  if (memo?.key === key) return memo.boot;
  const boot = read<Boot>((all, dir) => {
    const metadata = Object.fromEntries(
      all<{ key: string; value: string }>(sql`SELECT * FROM metadata`).map((x) => [x.key, x.value]),
    );
    const manifest = JSON.parse(readFileSync(dir + '/SOURCES.json', 'utf8'));
    const benchmarks = all<Benchmark>(sql`WITH totals AS (
      SELECT benchmark, sum(n) AS n, json_group_array(DISTINCT source) AS scored FROM score_counts GROUP BY benchmark
    ), origin AS (SELECT benchmark, json_group_array(DISTINCT source) AS sources FROM catalog GROUP BY benchmark)
    SELECT b.id,b.name,b.domain,b.category,b.aliases,b.released,b.url,ifnull(t.n,0) AS count,origin.sources,t.scored
    FROM benchmarks b JOIN origin ON origin.benchmark=b.id LEFT JOIN totals t ON t.benchmark=b.id ORDER BY b.name COLLATE NOCASE`);
    for (const b of benchmarks) {
      b.sources = JSON.parse(String(b.sources));
      b.scored = JSON.parse(String(b.scored || '[]'));
    }
    const reports =
      all<DocumentRow>(sql`SELECT r.*,json_group_array(m.benchmark) FILTER(WHERE m.benchmark IS NOT NULL) AS items,
      json_group_array(m.benchmark) FILTER(WHERE m.tracker=1) AS tracker
      FROM reports r LEFT JOIN mentions m ON r.id=m.report GROUP BY r.id ORDER BY r.published DESC,r.model`);
    for (const r of reports) {
      r.items = JSON.parse(String(r.items));
      r.tracker = JSON.parse(String(r.tracker));
    }
    const sources =
      all<SourceInfo>(sql`SELECT id,name,author,license,url,terms,policy,state,at,description,version,warnings,
      (SELECT count(distinct benchmark) FROM catalog WHERE source=s.id) benchmarks,
      (SELECT coalesce(sum(n),0) FROM score_counts WHERE source=s.id) scores,
      (SELECT count(*) FROM reports WHERE source=s.id) reports,
      (SELECT count(*) FROM artifacts WHERE source=s.id) artifacts,
      (SELECT count(*) FROM observations WHERE source=s.id AND can_export=1) exported
      FROM sources s ORDER BY (state='link'),scores DESC,name`);
    for (const s of sources) s.warnings = JSON.parse(String(s.warnings));
    const models = all<Count>(
      sql`SELECT count(DISTINCT model) n FROM scores WHERE lower(model) NOT LIKE '%study aggregate%'`,
    )[0].n;
    const saturation = all<Boot['saturation'][number]>(
      sql`SELECT benchmark,version,value FROM observations WHERE source='benchmark_saturation' AND metric='Saturation index' ORDER BY value DESC`,
    );
    return {
      saturation,
      created: metadata.created,
      scope: metadata.scope,
      benchmarks,
      reports,
      sources,
      models,
      scores: benchmarks.reduce((sum, b) => sum + b.count, 0),
      exported: manifest.rows,
      downloads: manifest.files,
    };
  });
  memo = { key, boot };
  return boot;
}

export function getScores(benchmark: string, source: string, protocol: string, raw = false) {
  return read<Scores>((all) => {
    const groups =
      all<Group>(sql`SELECT p.*,c.n,c.models FROM protocols p JOIN score_counts c ON c.protocol=p.id
      WHERE p.benchmark=${benchmark} ${source ? sql`AND p.source=${source}` : sql.empty()}
      ORDER BY (p.source='arena_history') ASC, (p.comparable AND c.models>1) DESC, (p.name LIKE '% / overall / %') DESC,
        (p.kind='official') DESC, (lower(p.metric) IN ('accuracy','resolution rate','resolved')) DESC,
        c.n DESC,p.name,p.metric`);
    const group = groups.find((g) => g.id === protocol) || groups[0] || null;
    if (!group) return { groups, group, rows: [] };
    if (raw) {
      const rows =
        all<Result>(sql`SELECT id,model,organization,value,reported,verified,source_rank,url,notes,protocol_id AS groupId
        FROM observations WHERE benchmark=${benchmark} ${source ? sql`AND source=${source}` : sql.empty()}
        ORDER BY kind='official' DESC,reported DESC,model,metric`);
      return { groups, group, rows };
    }
    const direction = group.lower ? sql`ASC` : sql`DESC`;
    const order = group.comparable
      ? sql`value ${direction},model`
      : sql`coalesce(source_rank,9999999), model`;
    const rows = all<Result>(sql`SELECT id,model,organization,value,reported,verified,source_rank,url,notes,
      ${group.comparable ? sql`rank() OVER(ORDER BY value ${direction})` : sql`NULL`} AS ranking
      FROM scores WHERE protocol=${group.id} ORDER BY ${order}`);
    return { groups, group, rows };
  });
}

export function getDetail(type: string, id: string) {
  return read<Details>((all) => {
    if (type === 'source')
      return {
        notice: all<{ notice: string }>(sql`SELECT notice FROM sources WHERE id=${id}`)[0]?.notice,
        files: all(sql`SELECT url,at,sha256,bytes FROM artifacts WHERE source=${id} ORDER BY url`),
      };
    if (type === 'report')
      return {
        locations: all(sql`SELECT benchmark,locator FROM mentions WHERE report=${id} AND locator<>''`),
      };
    return {
      description: all<{ description: string }>(sql`SELECT description FROM benchmarks WHERE id=${id}`)[0]
        ?.description,
      catalog: all(sql`SELECT source,original_name,url FROM catalog WHERE benchmark=${id}`),
    };
  });
}

export function compare(source: string, models: string[]) {
  return read<Comparison>((all) => {
    if (models.length < 2 || models.length > 4 || new Set(models).size !== models.length)
      return { models, axes: [] };
    const ids = sql.join(
      models.map((name) => sql`${name}`),
      sql`,`,
    );
    const data = all<{
      id: string;
      name: string;
      label: string;
      metric: string;
      unit: string;
      model: string;
      value: number;
      percentile: number;
    }>(sql`
      WITH eligible AS (
        SELECT p.id FROM protocols p JOIN scores s ON p.id=s.protocol
        WHERE p.source=${source} AND p.comparable=1 AND s.model IN (${ids})
        GROUP BY p.id HAVING count(DISTINCT s.model)=${models.length} AND count(*)=${models.length}
      ), ranks AS (
        SELECT s.model,s.value,p.id,b.name,p.name AS label,p.metric,p.unit,
          100*(1-percent_rank() OVER (PARTITION BY p.id ORDER BY CASE WHEN p.lower THEN s.value ELSE -s.value END)) percentile
        FROM eligible e JOIN protocols p ON p.id=e.id JOIN benchmarks b ON b.id=p.benchmark JOIN scores s ON s.protocol=p.id
      ) SELECT * FROM ranks WHERE model IN (${ids}) ORDER BY name,label,metric`);
    const grouped = Map.groupBy(data, (d) => d.id);
    return {
      models,
      axes: [...grouped.values()].map((items) => {
        const r = items[0],
          seq = models.map((name) => items.find((x) => x.model === name)!);
        return {
          name: r.name,
          metric: r.metric,
          unit: r.unit,
          key: r.label,
          values: seq.map((x) => x.value),
          percentiles: seq.map((x) => x.percentile),
        };
      }),
    };
  });
}
