import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Search,
  LoaderCircle,
  Info,
} from 'lucide-react';
import { Empty, Select, Tooltip } from 'antd';
import { category, fmt } from '@/lib/constants';
import type { Boot, Benchmark } from '@/lib/types';

export const App = createContext<{
  boot: Boot;
  byId: Map<string, Benchmark>;
  open: (type: string, id: string) => void;
  q: (key: string, fallback?: string) => string;
  set: (entries: Record<string, string>, replace?: boolean) => void;
}>(null!);
export const useApp = () => useContext(App);
export const ext = (url?: string) => (/^https?:\/\//i.test(url || '') ? url : undefined);
export function Out({ url, children = '原始来源' }: { url?: string; children?: ReactNode }) {
  return ext(url) ? (
    <a className="link out" target="_blank" rel="noopener noreferrer" href={ext(url)}>
      {children}
      <ExternalLink size={13} />
    </a>
  ) : null;
}
export function EmptyState({ text = '没有符合条件的记录' }: { text?: string }) {
  return (
    <div className="empty">
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text} />
    </div>
  );
}
export function Heading({ title, children, hint }: { title: string; children?: ReactNode; hint?: string }) {
  return (
    <div className="boxhead">
      <h2>
        {title}
        {hint && (
          <Tooltip title={hint}>
            <button type="button" aria-label={hint} className="info">
              <Info size={15} />
            </button>
          </Tooltip>
        )}
      </h2>
      <div className="tools">{children}</div>
    </div>
  );
}
export function Title({
  name,
  children,
  description,
}: {
  name: string;
  children?: ReactNode;
  description?: ReactNode;
}) {
  return (
    <div className="title-row">
      <div className="title-text">
        <h1>{name}</h1>
        {description && <div className="sub">{description}</div>}
      </div>
      <div className="tools">{children}</div>
    </div>
  );
}
export function Tag({ domain }: { domain: string }) {
  const group =
    domain.match(/agent|tool|computer/) && !domain.includes('coding')
      ? 'blue'
      : domain.match(/coding|code/)
        ? 'jade'
        : domain.match(/math|reason|knowledge/)
          ? 'purple'
          : domain.match(/science|bio|health/)
            ? 'amber'
            : domain.match(/vision|multi|preference/)
              ? 'pink'
              : 'gray';
  return <span className={'tag ' + group}>{category(domain)}</span>;
}
export function Input({
  value,
  change,
  placeholder,
}: {
  value: string;
  change: (s: string) => void;
  placeholder: string;
}) {
  return (
    <label className="input">
      <Search size={15} />
      <input
        type="search"
        aria-label={placeholder}
        value={value}
        placeholder={placeholder}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}
export function Delta({ value, rank = false }: { value: number | null; rank?: boolean }) {
  if (value == null || value === 0) return <span className="muted">{value === 0 ? '持平' : '—'}</span>;
  return (
    <span className={'delta ' + (value > 0 ? 'up' : 'down')}>
      {value > 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
      {rank ? Math.abs(value) : Math.abs(value).toFixed(1) + ' pp'}
    </span>
  );
}
export function Filter({
  label,
  value,
  options,
  change,
  width = 154,
  search = false,
}: {
  label: string;
  value: string;
  options: [string, string][];
  change: (x: string) => void;
  width?: number | string;
  search?: boolean;
}) {
  return (
    <Select
      aria-label={label}
      style={{ width, maxWidth: '100%' }}
      value={value}
      onChange={change}
      popupMatchSelectWidth={false}
      showSearch={search ? { optionFilterProp: 'label' } : false}
      options={options.map(([value, label]) => ({ value, label }))}
      notFoundContent="无匹配项"
    />
  );
}
export function More({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="link flex" href={href}>
      {children}
      <ArrowRight size={15} />
    </a>
  );
}
export function Paged<T>({
  items,
  children,
  size = 12,
}: {
  items: T[];
  children: (list: T[], start: number) => ReactNode;
  size?: number;
}) {
  const [selected, choose] = useState(1);
  const count = Math.ceil(items.length / size),
    page = Math.min(count, selected);
  useEffect(() => {
    choose(1);
  }, [items.length, items[0]]);
  if (!items.length) return <EmptyState />;
  const start = (page - 1) * size;
  return (
    <>
      {children(items.slice(start, start + size), start)}
      <div className="pager">
        <span>共 {fmt(items.length)} 条</span>
        {count > 1 && (
          <div className="flex">
            <button
              className="mini"
              aria-label="上一页"
              disabled={page <= 1}
              onClick={() => choose(page - 1)}
            >
              <ChevronLeft size={15} />
            </button>
            <span>
              {page} / {count}
            </span>
            <button
              className="mini"
              aria-label="下一页"
              disabled={page >= count}
              onClick={() => choose(page + 1)}
            >
              <ChevronRight size={15} />
            </button>
          </div>
        )}
      </div>
    </>
  );
}
export function Seg({
  items,
  value,
  change,
}: {
  items: [string, string][];
  value: string;
  change: (v: string) => void;
}) {
  return (
    <div className="seg">
      {items.map(([k, label]) => (
        <button
          key={k}
          aria-pressed={value === k}
          className={k === value ? 'on' : ''}
          onClick={() => change(k)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
export function useJSON<T>(url: string) {
  const [result, update] = useState<{ url: string; data?: T; error?: boolean }>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((data) => update({ url, data }))
      .catch(() => {
        if (!controller.signal.aborted) update({ url, error: true });
      });
    return () => controller.abort();
  }, [url]);
  const active = result?.url === url ? result : undefined;
  return {
    data: active?.data,
    waiting: active?.error ? (
      <EmptyState text="无法加载数据，请刷新后重试" />
    ) : (
      <div className="waiting">
        <LoaderCircle size={22} className="spin" />
        读取数据中
      </div>
    ),
  };
}
export function BenchButton({ id }: { id: string }) {
  const { open, byId } = useApp();
  return (
    <button className="bench-link" onClick={() => open('benchmark', id)}>
      {byId.get(id)?.name || id}
    </button>
  );
}
