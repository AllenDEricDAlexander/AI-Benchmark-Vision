import { DatabaseSync } from 'node:sqlite';
import { closeSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { zipSync } from 'fflate';
import { current } from '../lib/paths';
import { sha } from './database';

function csv(input: unknown) {
  let s = String(input ?? '');
  if (typeof input === 'string' && /^[\s]*[=+@-]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}

export function writeExports(dir: string) {
  const db = new DatabaseSync(dir + '/open.sqlite', { readOnly: true });
  try {
    if (
      db.prepare("SELECT value FROM metadata WHERE key='scope'").get()?.value !== 'open' ||
      db.prepare("SELECT 1 FROM sources WHERE policy<>'open' LIMIT 1").get() ||
      db.prepare('SELECT 1 FROM scores WHERE can_export<>1 LIMIT 1').get()
    )
      throw Error('Unsafe release');
    const sources = db
      .prepare(
        'SELECT id,name,author,url,license,terms,version,at,description,notice FROM sources ORDER BY name',
      )
      .all();
    const notices = sources
      .map((s) => [s.name, s.author, s.url, s.license, s.terms, s.notice].join('\n'))
      .join('\n\n');
    writeFileSync(
      dir + '/NOTICE.txt',
      'AI Benchmark Vision · Aggregate evaluation data\nOriginal attribution and license terms apply separately to each source.\n\n' +
        notices +
        '\n',
    );
    const query = db.prepare(
      `SELECT b.name AS benchmark_name,o.*,r.name AS source_name,r.author,r.url AS source_home,r.license,r.terms,r.at AS fetched_at FROM observations o JOIN sources r ON r.id=o.source JOIN benchmarks b ON b.id=o.benchmark ORDER BY o.id`,
    );
    const handle = openSync(dir + '/scores.csv', 'w'),
      lines = openSync(dir + '/scores.jsonl', 'w');
    let n = 0;
    try {
      writeSync(
        handle,
        '\uFEFF' +
          query
            .columns()
            .map((c) => csv(c.name))
            .join(',') +
          '\r\n',
      );
      for (const row of query.iterate()) {
        writeSync(handle, Object.values(row).map(csv).join(',') + '\r\n');
        writeSync(lines, JSON.stringify(row) + '\n');
        n++;
      }
    } finally {
      closeSync(handle);
      closeSync(lines);
    }
    const files = ['scores.csv', 'scores.jsonl', 'open.sqlite', 'NOTICE.txt'].map((name) => {
      const content = readFileSync(dir + '/' + name);
      return { name, bytes: content.length, sha256: sha(content) };
    });
    writeFileSync(
      dir + '/SOURCES.json',
      JSON.stringify(
        {
          created: db.prepare("SELECT value FROM metadata WHERE key='created'").get()?.value,
          rows: n,
          files,
          sources,
        },
        null,
        2,
      ),
    );
    // Enumerate the five releasable files. Never archive the whole snapshot directory.
    const contents = Object.fromEntries(
      [...files.map((f) => f.name), 'SOURCES.json'].map((name) => [name, readFileSync(dir + '/' + name)]),
    );
    writeFileSync(dir + '/benchmark-vision-open.zip', zipSync(contents, { level: 6 }));
    console.log('公开下载包', n, '条成绩', sources.length, '个来源');
  } finally {
    db.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  writeExports(current());
