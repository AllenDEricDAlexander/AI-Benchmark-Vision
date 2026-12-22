import { compare } from '@/lib/db';
export function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  return Response.json(compare(p.get('source') || '', p.getAll('model')));
}
