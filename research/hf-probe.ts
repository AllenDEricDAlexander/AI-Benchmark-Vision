// Local pilot only. Public leaderboard access does not establish redistribution rights.
// Run from the repo root with Node.js 24.12+ or 26: node research/hf-probe.ts [org/dataset ...]
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';

const sample = [
  'harborframework/terminal-bench', 'harborframework/terminal-bench-2.0',
  'harborframework/terminal-bench-2.1', 'cais/hle', 'SWE-bench/SWE-bench_Verified',
  'ScaleAI/SWE-bench_Pro', 'datacurve/deep-swe', 'Idavidrein/gpqa', 'openai/gsm8k',
  'TIGER-Lab/MMLU-Pro', 'MMMU/MMMU_Pro', 'MathArena/aime_2026',
];

function parseRow(item: unknown, index: number) {
  const row = item as Record<string, unknown> | null;
  if (!row || typeof row.modelId !== 'string' || !row.modelId.trim() ||
      typeof row.value !== 'number' || !Number.isFinite(row.value) ||
      typeof row.rank !== 'number' || !Number.isInteger(row.rank) || row.rank < 1 ||
      typeof row.verified !== 'boolean') {
    throw new Error(`Invalid leaderboard row ${index + 1}`);
  }
  const source = row.source as { url?: unknown } | null;
  return {
    model: row.modelId, value: row.value, rank: row.rank, verified: Number(row.verified),
    lower: typeof row.lower_is_better === 'boolean' ? Number(row.lower_is_better) : null,
    url: typeof source?.url === 'string' && /^https?:\/\//i.test(source.url) ? source.url : null,
    file: typeof row.filename === 'string' ? row.filename : null,
    notes: typeof row.notes === 'string' ? row.notes : null,
  };
}

async function collect(ids: string[]) {
  for (const id of ids) {
    if (!/^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(id)) throw new Error(`Expected org/dataset, got ${id}`);
  }
  mkdirSync('data/local', { recursive: true });
  const db = new DatabaseSync('data/local/hf-probe.sqlite', { timeout: 5000 });
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY, dataset TEXT NOT NULL, endpoint TEXT NOT NULL,
        fetched_at TEXT NOT NULL, sha256 TEXT NOT NULL, UNIQUE(dataset, sha256)
      );
      CREATE TABLE IF NOT EXISTS results (
        snapshot_id INTEGER REFERENCES snapshots(id), position INTEGER, model_id TEXT NOT NULL,
        value REAL NOT NULL, rank INTEGER NOT NULL, verified INTEGER NOT NULL, lower_is_better INTEGER,
        source_url TEXT, filename TEXT, notes TEXT, PRIMARY KEY(snapshot_id, position)
      );
    `);
    const addSnapshot = db.prepare(`INSERT INTO snapshots(dataset, endpoint, fetched_at, sha256)
      VALUES (?, ?, ?, ?) ON CONFLICT(dataset, sha256) DO NOTHING`);
    const addRow = db.prepare('INSERT INTO results VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    for (const [index, id] of ids.entries()) {
      if (index) await delay(1000);
      const url = `https://huggingface.co/api/datasets/${id}/leaderboard`;
      try {
        const res = await fetch(url, {
          signal: AbortSignal.timeout(20000), redirect: 'error',
          headers: { Accept: 'application/json', 'User-Agent': 'AI-Benchmark-Vision/0.1 (research)' },
        });
        if (!res.ok) {
          await res.body?.cancel();
          console.error(id, res.status, res.headers.get('retry-after') ?? '');
          process.exitCode = 1;
          if (res.status === 429 || res.status === 403) break;
          continue;
        }
        const payload: unknown = await res.json();
        if (!Array.isArray(payload) || !payload.length) throw new Error('Missing or empty leaderboard');
        const rows = payload.map(parseRow);
        // HF can swap both position and numeric rank for equal scores. Keep the set of
        // occupied ranks per score, but ignore which tied model got each one.
        const canonical = {
          observations: rows.map(({ rank: _, ...row }) => JSON.stringify(row)).sort(),
          ranks: rows.map(r => JSON.stringify([r.lower, r.value, r.rank])).sort(),
        };
        const hash = createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = addSnapshot.run(id, url, new Date().toISOString(), hash);
          if (result.changes) {
            rows.forEach((r, i) => addRow.run(result.lastInsertRowid, i + 1, r.model, r.value,
              r.rank, r.verified, r.lower, r.url, r.file, r.notes));
          }
          db.exec('COMMIT');
          console.log(id, result.changes ? 'saved' : 'unchanged', rows.length);
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      } catch (error) {
        console.error(id, error instanceof Error ? error.message : error);
        process.exitCode = 1;
      }
    }
  } finally {
    db.close();
  }
}

const args = process.argv.slice(2);
await collect(args.length ? [...new Set(args)] : sample);
