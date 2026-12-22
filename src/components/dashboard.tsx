'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ConfigProvider, Drawer, Modal } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { Search, Menu, ArrowUpRight, Database, FileText, ArrowRight, Command } from 'lucide-react';
import type { Boot } from '@/lib/types';
import { findText } from '@/lib/stats';
import { App, EmptyState, useApp, Out } from './common';
import { Overview, Catalog } from './overview';
import { Reports, Labs, Inspector } from './reports';
import { ScoresPage } from './scores';
import { TrendsPage } from './trends';
import { Sources } from './sources';

const pages = [
  ['overview', '总览'],
  ['benchmarks', '评测库'],
  ['scores', '模型排行'],
  ['trends', '模型趋势'],
  ['labs', '实验室'],
  ['reports', '发布报告'],
  ['sources', '数据源'],
];
const linkTo = (k: string) => (k === 'overview' ? '/' : '/' + k);
function Spotlight({ close }: { close: () => void }) {
  const [word, setWord] = useState('');
  const { boot, open } = useApp();
  const benches = boot.benchmarks
    .filter((b) =>
      word
        ? findText(word, b.name, b.id, b.aliases)
        : ['terminal_bench', 'hle', 'swe_bench_verified', 'livecodebench', 'chatbot_arena'].includes(b.id),
    )
    .slice(0, 7);
  const reports = word ? boot.reports.filter((r) => findText(word, r.lab, r.model)).slice(0, 4) : [];
  function go(type: string, id: string) {
    close();
    open(type, id);
  }
  return (
    <div className="spot">
      <label>
        <Search size={20} />
        <input
          autoFocus
          placeholder="搜索评测、模型报告、实验室"
          aria-label="全局搜索"
          value={word}
          onChange={(e) => setWord(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              if (benches[0]) go('benchmark', benches[0].id);
              else if (reports[0]) go('report', reports[0].id);
            }
          }}
        />
      </label>
      {!!benches.length && <h4>{word ? '评测项目' : '热门评测'}</h4>}
      {benches.map((b) => (
        <button key={b.id} onClick={() => go('benchmark', b.id)}>
          <Database size={16} />
          {b.name}
          <ArrowRight size={15} />
        </button>
      ))}
      {!!reports.length && <h4>模型报告</h4>}
      {reports.map((r) => (
        <button key={r.id} onClick={() => go('report', r.id)}>
          <FileText size={15} />
          {r.lab} · {r.model}
          <ArrowRight size={15} />
        </button>
      ))}
      {!benches.length && !reports.length && <EmptyState />}
    </div>
  );
}
export default function Dashboard({ boot, page }: { boot: Boot; page: string }) {
  const [search, showSearch] = useState(false),
    [nav, showNav] = useState(false);
  const [detail, inspect] = useState<{ type: string; id: string } | null>(null);
  const query = useSearchParams();
  const byId = useMemo(() => new Map(boot.benchmarks.map((b) => [b.id, b])), [boot.benchmarks]);
  const q = (k: string, fallback = '') => query.get(k) || fallback;
  function set(changes: Record<string, string>, replace = false) {
    const url = new URL(location.href);
    for (const [k, v] of Object.entries(changes))
      if (v) url.searchParams.set(k, v);
      else url.searchParams.delete(k);
    if (replace) history.replaceState(null, '', url);
    else history.pushState(null, '', url);
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        showSearch(true);
      }
    }
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);
  const items = pages.map(([k, label]) => (
    <Link
      key={k}
      className={page === k ? 'active' : ''}
      aria-current={page === k ? 'page' : undefined}
      href={linkTo(k)}
      onClick={() => showNav(false)}
      prefetch={false}
    >
      {label}
    </Link>
  ));
  const labels: Record<string, string> = {
    benchmark: '评测详情',
    source: '来源与署名',
    report: '报告详情',
    lab: '实验室详情',
  };
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: '#315fe9',
          fontSize: 13,
          borderRadius: 8,
          controlHeight: 36,
          colorBorder: '#dae1ec',
          colorText: '#24314b',
          fontFamily: 'Inter Variable, PingFang SC, Microsoft YaHei, sans-serif',
        },
      }}
    >
      <App.Provider value={{ boot, byId, q, set, open: (type, id) => inspect({ type, id }) }}>
        <header className="header">
          <div className="container navbar">
            <button className="menu" aria-label="打开导航" onClick={() => showNav(true)}>
              <Menu size={22} />
            </button>
            <Link className="logo" href="/" prefetch={false} aria-label="Benchmark Vision 首页">
              <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden>
                <path fill="#88adff" d="M1 18 10 13 10 29 1 34Z" />
                <path fill="#5384fc" d="M12 11 21 6 21 25 12 30Z" />
                <path fill="#2558e4" d="M23 6 32 1 32 21 23 26Z" />
              </svg>
              <span>
                Benchmark <b>Vision</b>
              </span>
            </Link>
            <nav>{items}</nav>
            <div className="navtools">
              <button className="quick" onClick={() => showSearch(true)} aria-label="搜索">
                <Search size={16} />
                <span>搜索</span>
                <kbd>
                  <Command size={12} /> K
                </kbd>
              </button>
              <a
                className="git"
                href="https://github.com/AllenDEricDAlexander/AI-Benchmark-Vision"
                aria-label="GitHub 项目仓库"
                target="_blank"
                rel="noreferrer"
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 .6a11.65 11.65 0 0 0-3.68 22.7c.58.1.8-.25.8-.56v-2.19c-3.24.7-3.93-1.37-3.93-1.37-.53-1.35-1.3-1.71-1.3-1.71-1.05-.73.08-.71.08-.71 1.17.08 1.79 1.19 1.79 1.19 1.04 1.78 2.73 1.26 3.39.96.1-.75.4-1.26.74-1.55-2.59-.29-5.31-1.29-5.31-5.76 0-1.27.45-2.31 1.2-3.13-.12-.29-.52-1.48.12-3.1 0 0 .98-.31 3.21 1.2a11.16 11.16 0 0 1 5.84 0c2.23-1.51 3.2-1.2 3.2-1.2.65 1.62.25 2.81.13 3.1.75.82 1.2 1.86 1.2 3.13 0 4.48-2.73 5.46-5.32 5.75.42.36.79 1.07.79 2.16v3.23c0 .31.21.67.8.56A11.65 11.65 0 0 0 12 .6Z" />
                </svg>
              </a>
            </div>
          </div>
        </header>
        <main className="container">
          {page === 'overview' ? (
            <Overview />
          ) : page === 'benchmarks' ? (
            <Catalog />
          ) : page === 'scores' ? (
            <ScoresPage />
          ) : page === 'trends' ? (
            <TrendsPage />
          ) : page === 'labs' ? (
            <Labs />
          ) : page === 'reports' ? (
            <Reports />
          ) : (
            <Sources />
          )}
        </main>
        <footer className="container foot">
          <span>Benchmark Vision · {boot.scope === 'open' ? '公开数据' : '本地研究版'}</span>
          <span>
            数据来源　
            {boot.scope === 'local' && (
              <>
                <Out url="https://arxiv.org/abs/2609.11115">Benchmark Radar</Out>　
              </>
            )}
            <Out url="https://llm-stats.com/">LLM Stats</Out>　
            <a href="/sources">
              全部署名 <ArrowUpRight size={13} />
            </a>
          </span>
        </footer>
        <Modal
          open={search}
          onCancel={() => showSearch(false)}
          closable={false}
          footer={null}
          destroyOnHidden
          width={540}
        >
          <Spotlight close={() => showSearch(false)} />
        </Modal>
        <Drawer
          open={nav}
          onClose={() => showNav(false)}
          title="Benchmark Vision"
          placement="left"
          size={250}
        >
          <nav className="navsmall">{items}</nav>
        </Drawer>
        <Drawer
          title={detail ? labels[detail.type] : ''}
          size="min(630px, 100vw)"
          open={!!detail}
          onClose={() => inspect(null)}
          destroyOnHidden
        >
          {detail && <Inspector key={detail.type + detail.id} {...detail} />}
        </Drawer>
      </App.Provider>
    </ConfigProvider>
  );
}
