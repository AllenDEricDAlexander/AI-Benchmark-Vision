import { getScores } from '@/lib/db';
export function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  return Response.json(
    getScores(p.get('benchmark') || '', p.get('source') || '', p.get('protocol') || '', p.get('raw') === '1'),
  );
}
