import { notFound } from 'next/navigation';
import { getBoot } from '@/lib/db';
import Dashboard from '@/components/dashboard';

export const dynamic = 'force-dynamic';
export default async function Page({ params }: { params: Promise<{ page?: string[] }> }) {
  const page = (await params).page?.join('/') || 'overview';
  if (!['overview', 'benchmarks', 'scores', 'trends', 'labs', 'reports', 'sources'].includes(page))
    notFound();
  const boot = getBoot();
  if (!boot)
    return (
      <main className="blank">
        <h1>还没有数据快照</h1>
        <p>
          在项目根目录执行 <code>npm run crawl</code> 后刷新页面。
        </p>
      </main>
    );
  return <Dashboard boot={boot} page={page} />;
}
