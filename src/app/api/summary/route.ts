import { getBoot } from '@/lib/db';
export const dynamic = 'force-dynamic';
export function GET() {
  const b = getBoot();
  if (!b) return new Response(null, { status: 503 });
  return Response.json({
    created: b.created,
    scope: b.scope,
    benchmarks: b.benchmarks.length,
    models: b.models,
    reports: b.reports.filter((r) => r.status !== 'candidate').length,
    scores: b.scores,
    exported: b.exported,
    sources: b.sources,
  });
}
