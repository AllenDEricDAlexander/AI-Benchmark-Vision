import { getDetail } from '@/lib/db';
export function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  return Response.json(getDetail(p.get('type') || '', p.get('id') || ''));
}
