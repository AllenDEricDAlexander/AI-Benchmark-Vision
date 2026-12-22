import { sql } from 'drizzle-orm';
import { read } from './db';
import { validDate, type TimedScore, type Instrument, type DateBasis, type TrendData } from './trends';

export function getTrends(basis: DateBasis, benchmark: string, protocol: string): TrendData {
  return read((all) => {
    // Backwards-compatible read for local snapshots made before the dedicated column existed.
    const hasRelease = all<{ name: string }>(sql`PRAGMA table_info(scores)`).some(
      (x) => x.name === 'model_released',
    );
    const released = hasRelease
      ? sql`s.model_released`
      : sql`CASE WHEN p.source='epoch' AND instr(s.notes,'Model release date: ')>0 THEN substr(s.notes,instr(s.notes,'Model release date: ')+20,10) END`;
    const date = basis === 'release' ? released : sql`s.reported`;
    const cols = sql`s.id,s.model,s.organization,s.value,s.url,s.reported,${released} AS released,s.source_rank AS rank,p.source,${date} AS date`;
    if (basis === 'arena') {
      // Same official text/overall board only. If updates overlap during an upstream refresh,
      // keep exactly one complete publication per month, including the latest partial month.
      const rows = all<TimedScore>(sql`WITH publications AS (
        SELECT p.id,row_number() OVER(PARTITION BY substr(s.reported,1,7) ORDER BY s.reported DESC, p.source='arena' DESC,p.id) AS pick
        FROM protocols p JOIN scores s ON s.protocol=p.id
        WHERE p.source IN ('arena_history','arena') AND p.benchmark='chatbot_arena' AND p.metric='Arena Score'
          AND p.name LIKE 'Arena text / overall / %' AND p.unit='points' AND p.comparable=1
        GROUP BY p.id,s.reported)
        SELECT ${cols} FROM publications t JOIN protocols p ON p.id=t.id JOIN scores s ON s.protocol=p.id
        WHERE t.pick=1 ORDER BY s.reported,s.source_rank,s.id`).filter((x) => validDate(x.date));
      const selected = {
        benchmark: 'chatbot_arena',
        protocol: '',
        source: 'arena',
        version: 'Monthly',
        title: 'Arena Text · Overall',
        metric: 'Arena Score',
        unit: 'points',
        lower: 0,
        dates: new Set(rows.map((r) => r.date)).size,
        dated: rows.length,
        total: rows.length,
      };
      return {
        basis,
        instruments: rows.length ? [selected] : [],
        selected: rows.length ? selected : null,
        rows,
      };
    }
    const instruments = all<Instrument>(sql`
      SELECT p.benchmark, p.id AS protocol, p.source, p.version, p.name AS title, p.metric, p.unit, p.lower,
        count(DISTINCT ${date}) AS dates, count(*) AS total,count(${date}) AS dated
      FROM protocols p JOIN scores s ON s.protocol=p.id
      WHERE p.comparable=1 AND p.source NOT IN ('arena','arena_history') ${basis === 'release' ? sql`AND p.source='epoch'` : sql.empty()}
      GROUP BY p.id HAVING dates>0
      ORDER BY p.benchmark='gpqa_diamond' DESC, p.source='epoch' DESC,dates DESC, p.metric='Resolution rate' DESC,dated DESC,p.name,p.id`);
    const selected =
      (protocol
        ? instruments.find((i) => i.protocol === protocol && (!benchmark || i.benchmark === benchmark))
        : benchmark
          ? instruments.find((i) => i.benchmark === benchmark)
          : instruments[0]) ?? null;
    if (!selected) return { basis, instruments, selected, rows: [] };
    const rows = all<TimedScore>(sql`SELECT ${cols} FROM protocols p JOIN scores s ON p.id=s.protocol
      WHERE p.id=${selected.protocol} AND ${date} IS NOT NULL ORDER BY date,s.model,s.id`).filter((r) =>
      validDate(r.date),
    );
    selected.dated = rows.length;
    return { basis, instruments, selected, rows };
  });
}
