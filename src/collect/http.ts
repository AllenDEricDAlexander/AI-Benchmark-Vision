import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { AsyncLocalStorage } from 'node:async_hooks';

const dir = 'data/cache/http';
type Options = { ttl?: number; maxBytes?: number; timeout?: number; body?: unknown };
export type Artifact = {
  url: string;
  sha256: string;
  at: string;
  size: number;
  etag?: string;
  modified?: string;
};
export const capture = new AsyncLocalStorage<Map<string, Artifact>>();
const digest = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
async function atomic(path: string, data: Buffer | string) {
  const staging = path + '.' + randomUUID();
  await writeFile(staging, data);
  await rename(staging, path);
}

// Workers in different processes share the same per-host rate limit.
async function takeSlot(host: string) {
  const file = dir + '/' + host + '.slot';
  for (;;) {
    try {
      await writeFile(file, '', { flag: 'wx' });
      return;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      const s = await stat(file).catch(() => null);
      if (!s) continue;
      const ms = 1000 - (Date.now() - s.mtimeMs);
      if (ms > 0) await wait(ms + Math.random() * 100);
      else await rm(file, { force: true });
    }
  }
}

export async function bytes(
  url: string,
  { ttl = 86400, maxBytes = 180 * 1024 * 1024, timeout = 90000, body }: Options = {},
): Promise<Buffer> {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:') throw new Error('Only HTTPS sources are supported');
  await mkdir(dir, { recursive: true });
  const encoded = body === undefined ? undefined : JSON.stringify(body);
  const key = encoded ? url + '#' + digest(encoded) : url;
  const file = dir + '/' + digest(key);
  const previous: Artifact | null = await readFile(file + '.json', 'utf8')
    .then(JSON.parse)
    .catch(() => null);
  const cached = async () => {
    if (!previous || previous.size > maxBytes) return null;
    const b = await readFile(file).catch(() => null);
    if (!b || digest(b) !== previous.sha256) return null;
    capture.getStore()?.set(key, previous);
    return b;
  };
  if (
    previous &&
    (process.env.CRAWL_OFFLINE ||
      (!process.env.CRAWL_REFRESH && Date.parse(previous.at) + ttl * 1000 > Date.now()))
  ) {
    const b = await cached();
    if (b) return b;
  }
  if (process.env.CRAWL_OFFLINE) throw new Error('No cached file for ' + url);
  for (let attempt = 0; attempt < 3; attempt++) {
    await takeSlot(hostname);
    let response: Response;
    try {
      response = await fetch(url, {
        method: encoded ? 'POST' : 'GET',
        body: encoded,
        signal: AbortSignal.timeout(timeout),
        headers: {
          'User-Agent':
            'AI-Benchmark-Vision/0.1 (+https://github.com/AllenDEricDAlexander/AI-Benchmark-Vision)',
          ...(encoded ? { 'Content-Type': 'application/json' } : {}),
          ...(previous?.etag && !attempt ? { 'If-None-Match': previous.etag } : {}),
          ...(previous?.modified && !attempt ? { 'If-Modified-Since': previous.modified } : {}),
        },
      });
    } catch (e) {
      if (attempt === 2) throw e;
      await wait(1200 * (attempt + 1));
      continue;
    }
    if (response.status === 304 && previous) {
      const b = await cached();
      if (b) {
        previous.at = new Date().toISOString();
        await atomic(file + '.json', JSON.stringify(previous));
        return b;
      }
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      const retry = response.headers.get('retry-after');
      const ms = retry
        ? /^\d+$/.test(retry)
          ? Number(retry) * 1000
          : Date.parse(retry) - Date.now()
        : 1500 * 2 ** attempt;
      const msg = 'HTTP ' + response.status + ' ' + url + (retry ? ' Retry-After ' + retry : '');
      if (
        attempt === 2 ||
        !(response.status === 429 || response.status >= 500) ||
        ms > 30000 ||
        !Number.isFinite(ms)
      )
        throw new Error(msg);
      await wait(Math.max(1000, ms));
      continue;
    }
    if (!response.body || Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel();
      throw new Error('Missing or oversized response ' + url);
    }
    const chunks: Buffer[] = [];
    let size = 0;
    const stream = response.body.getReader();
    for (;;) {
      const { value, done } = await stream.read();
      if (done) break;
      size += value.length;
      if (size > maxBytes) {
        await stream.cancel();
        throw new Error('Response exceeds size limit ' + url);
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
    if (!size) throw new Error('Empty response ' + url);
    const b = Buffer.concat(chunks);
    const meta: Artifact = {
      url,
      sha256: digest(b),
      at: new Date().toISOString(),
      size,
      etag: response.headers.get('etag') || undefined,
      modified: response.headers.get('last-modified') || undefined,
    };
    await atomic(file, b);
    await atomic(file + '.json', JSON.stringify(meta));
    capture.getStore()?.set(key, meta);
    return b;
  }
  throw new Error('Download failed ' + url);
}
export async function getText(url: string, options?: Options) {
  return (await bytes(url, options)).toString('utf8');
}
export async function getJSON<T = unknown>(url: string, options?: Options): Promise<T> {
  const s = await getText(url, options);
  try {
    return JSON.parse(s) as T;
  } catch {
    throw new Error('Expected JSON at ' + url);
  }
}
