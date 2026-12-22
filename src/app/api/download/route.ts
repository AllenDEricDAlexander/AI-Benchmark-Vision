import { current } from '@/lib/paths';
import { createReadStream, statSync } from 'node:fs';
import { Readable } from 'node:stream';
const formats = new Map([
  ['scores.csv', 'text/csv'],
  ['scores.jsonl', 'application/x-ndjson'],
  ['open.sqlite', 'application/vnd.sqlite3'],
  ['NOTICE.txt', 'text/plain'],
  ['SOURCES.json', 'application/json'],
  ['benchmark-vision-open.zip', 'application/zip'],
]);
export function GET(req: Request) {
  const name = new URL(req.url).searchParams.get('file') || '';
  const mime = formats.get(name);
  if (!mime) return new Response('Unknown download', { status: 404 });
  const path = current() + '/' + name;
  return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, {
    headers: {
      'Content-Type': mime,
      'Content-Length': String(statSync(path).size),
      'Content-Disposition': 'attachment; filename="' + name + '"',
      'Cache-Control': 'private, no-store',
    },
  });
}
