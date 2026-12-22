import { getTrends } from '@/lib/trend-query';

export const dynamic = 'force-dynamic';
export function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const basis = p.get('basis') || 'release';
  if (basis !== 'release' && basis !== 'arena' && basis !== 'record')
    return Response.json({ error: '不支持的时间口径' }, { status: 400 });
  return Response.json(getTrends(basis, p.get('benchmark') || '', p.get('protocol') || ''));
}
