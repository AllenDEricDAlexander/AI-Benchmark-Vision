import {
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  appendFileSync,
  rmSync,
  readdirSync,
} from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { root } from '../lib/paths';
import type { Source } from './contract';
import { capture, type Artifact } from './http';
import { buildDatabase, validatePack, sha, type Pack, type SnapshotSource } from './database';
import { writeExports } from './export';
import { sources as reports } from './reports';
import { sources as official } from './official';
import { sources as structured } from './structured';
import { sources as community } from './community';
import { sources as extras } from './extras';
import { sources as chinese } from './chinese';

const registry = [...reports, ...official, ...structured, ...community, ...chinese, ...extras];
const flags = process.argv.slice(2);
if (flags.includes('--list')) {
  console.table(registry.map(({ id, name, policy }) => ({ id, name, policy })));
  process.exit(0);
}
if (flags.includes('--offline')) process.env.CRAWL_OFFLINE = '1';
if (flags.includes('--refresh')) process.env.CRAWL_REFRESH = '1';
const requested = flags
  .find((s) => s.startsWith('--only='))
  ?.slice(7)
  .split(',');
if (requested?.some((id) => !registry.some((s) => s.id === id && s.collect)))
  throw Error('Unknown source; try npm run crawl -- --list');
if (new Set(registry.map((s) => s.id)).size !== registry.length) throw Error('Duplicate source identifier');
const base = 'data/cache/packs';
const started = new Date().toISOString();
mkdirSync(base, { recursive: true });
mkdirSync(root, { recursive: true });
const errors = new Map<string, string>();
const pathFor = (s: Source) => base + '/' + s.id + '.json.gz';
function load(s: Source): Pack | undefined {
  if (existsSync(pathFor(s))) return JSON.parse(gunzipSync(readFileSync(pathFor(s))).toString());
}
function* entries(): Generator<SnapshotSource> {
  for (const source of registry) {
    const pack = source.collect ? load(source) : undefined;
    const issueFile = pathFor(source) + '.error';
    const error =
      errors.get(source.id) ||
      (existsSync(issueFile)
        ? readFileSync(issueFile, 'utf8')
        : source.collect && !pack
          ? '尚未采集'
          : undefined);
    yield { source, pack, error };
  }
}
async function collect(source: Source) {
  if (!source.collect || flags.includes('--rebuild') || (requested && !requested.includes(source.id))) return;
  const id = source.id;
  const artifacts = new Map<string, Artifact>();
  const before = Date.now();
  const file = pathFor(source);
  let state = 'ok',
    rows = 0,
    digest = '';
  try {
    console.log('→', id);
    const data = await capture.run(artifacts, source.collect);
    digest = sha(JSON.stringify(data));
    const pack = { at: new Date().toISOString(), artifacts: [...artifacts.values()], digest, data };
    validatePack(source, pack);
    rows = data.scores.length;
    const old = load(source);
    if (
      old &&
      !flags.includes('--accept-drop') &&
      ['every-eval-ever', 'hf-community'].includes(id) &&
      /\b[1-9]\d* failed\b/.test(data.warnings?.[0] || '')
    )
      throw Error('部分榜单请求失败，保留上一版。' + data.warnings![0]);
    if (
      old &&
      !flags.includes('--accept-drop') &&
      (rows < old.data.scores.length * 0.75 || data.benchmarks.length < old.data.benchmarks.length * 0.75)
    )
      throw Error('记录数下降超过 25%，保留上一版。核实后可用 --accept-drop');
    if (old && old.digest !== digest) {
      const previous = base + '/history/' + id;
      mkdirSync(previous, { recursive: true });
      writeFileSync(previous + '/' + old.digest + '.json.gz', readFileSync(file));
    }
    const tmp = file + '.' + process.pid;
    writeFileSync(tmp, gzipSync(JSON.stringify(pack), { level: 2 }));
    renameSync(tmp, file);
    rmSync(file + '.error', { force: true });
    console.log(
      '✓',
      id,
      data.benchmarks.length,
      '项',
      rows,
      '条',
      data.reports?.length ?? 0,
      '份报告',
      data.warnings?.length ?? 0,
      '条说明',
    );
  } catch (e) {
    const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    console.error('×', id, message);
    errors.set(id, message);
    state = 'failed';
    writeFileSync(file + '.error', message);
  }
  appendFileSync(
    base + '/runs.jsonl',
    JSON.stringify({
      started,
      id,
      state,
      rows,
      digest,
      elapsedMs: Date.now() - before,
      error: errors.get(id),
    }) + '\n',
  );
}
async function main() {
  const todo = [...registry];
  async function worker() {
    let s;
    while ((s = todo.shift())) await collect(s);
  }
  await Promise.all([worker(), worker(), worker()]);
  const created = new Date().toISOString(),
    name = created.replace(/\D/g, '');
  const stage = root + '/.stage-' + name;
  mkdirSync(stage);
  const local = buildDatabase(stage + '/local.sqlite', entries(), false, created);
  if (!local?.benchmarks) throw Error('没有成功的数据源，保留旧快照');
  const open = buildDatabase(stage + '/open.sqlite', entries(), true, created);
  writeExports(stage);
  renameSync(stage, root + '/' + name);
  writeFileSync(root + '/current.next', name);
  renameSync(root + '/current.next', root + '/current');
  for (const old of readdirSync(root)
    .filter((n) => /^\d{17}$/.test(n))
    .sort()
    .slice(0, -3))
    rmSync(root + '/' + old, { recursive: true, force: true });
  console.log('快照', name, { local, open });
  if (errors.size) process.exitCode = 1;
}

const lock = root + '/crawl.lock';
try {
  writeFileSync(lock, String(process.pid), { flag: 'wx' });
} catch {
  throw Error('已有采集任务运行。若进程异常退出，请核对 ' + lock + ' 中的 PID 后清理文件。');
}
try {
  await main();
} finally {
  rmSync(lock, { force: true });
}
