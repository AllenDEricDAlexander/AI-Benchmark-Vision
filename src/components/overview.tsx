import { useMemo, useState } from 'react';
import { DatePicker, Popover, Switch, Tooltip } from 'antd';
import dayjs from 'dayjs';
import {
  ArrowUpRight,
  CalendarDays,
  ChevronDown,
  Database,
  Building2,
  FileText,
  ChartNoAxesCombined,
  Download,
  SlidersHorizontal,
  ArrowRight,
  ChevronRight,
  Check,
  ArrowDownUp,
} from 'lucide-react';
import { colors, fmt, pct } from '@/lib/constants';
import {
  baseline,
  full,
  periodLabel,
  statistics,
  findText,
  type Span,
  type Window,
  type Stat,
} from '@/lib/stats';
import {
  useApp,
  Title,
  Heading,
  Input,
  Filter,
  Paged,
  BenchButton,
  Delta,
  EmptyState,
  Tag,
  Seg,
} from './common';
import { Trend, Spark } from './charts';
import { Breakdown } from './analysis';

const ranges: [string, Window][] = [
  ['全期', full],
  ['2024 年', { from: '2024-01-01', to: '2024-12-31' }],
  ['2025 年', { from: '2025-01-01', to: '2025-12-31' }],
  ['2024–2025', baseline],
  ['2026 年至 11/09', { from: '2026-01-01', to: '2026-11-09' }],
  ['2026 Q4 至 11/09', { from: '2026-10-01', to: '2026-11-09' }],
];
function Period({ value, change, label }: { value: Window; change: (v: Window) => void; label: string }) {
  const [visible, toggle] = useState(false);
  function apply(range: Window) {
    change(range);
    toggle(false);
  }
  return (
    <Popover
      trigger="click"
      open={visible}
      onOpenChange={toggle}
      placement="bottomRight"
      content={
        <div className="range-panel">
          <b>{label}</b>
          <div className="date-opts">
            {ranges.map(([text, p]) => (
              <button
                key={text}
                aria-pressed={p.from === value.from && p.to === value.to}
                onClick={() => apply(p)}
              >
                {text}
              </button>
            ))}
          </div>
          <DatePicker.RangePicker
            allowClear={false}
            value={[dayjs(value.from), dayjs(value.to)]}
            minDate={dayjs('2024-01-01')}
            maxDate={dayjs('2026-12-31')}
            onChange={(_, s) => {
              if (s[0] && s[1]) apply({ from: s[0], to: s[1] });
            }}
          />
        </div>
      }
    >
      <button className="btn" aria-label={label}>
        <CalendarDays size={16} />
        {periodLabel(value)}
        <ChevronDown size={14} />
      </button>
    </Popover>
  );
}
function usePeriod() {
  const { boot, q, set } = useApp();
  const period = (a: string, b: string, fallback: Window) => {
    const from = q(a),
      to = q(b);
    return /^20\d\d-\d\d-\d\d$/.test(from) && /^20\d\d-\d\d-\d\d$/.test(to) && from <= to
      ? { from, to }
      : fallback;
  };
  const range = period('from', 'to', full),
    prior = period('start', 'end', baseline);
  const lab = q('lab'),
    shared = q('shared') === '1',
    cat = q('category'),
    basis = q('basis');
  const span = (['year', 'half', 'quarter'].includes(q('step')) ? q('step') : 'half') as Span;
  const labs = useMemo(
    () => Array.from(new Set(boot.reports.filter((x) => x.status !== 'candidate').map((x) => x.lab))).sort(),
    [boot],
  );
  const categories = useMemo(
    () => Array.from(new Set(boot.benchmarks.map((b) => b.category))).sort(),
    [boot],
  );
  const stats = useMemo(() => {
    const rows = boot.reports.filter(
      (x) =>
        x.status !== 'candidate' &&
        (!lab || x.lab === lab) &&
        (!basis || (basis === 'direct' ? !x.compiled_from : !!x.compiled_from)),
    );
    return statistics(boot.benchmarks, rows, range, prior, span, shared);
  }, [boot, lab, range.from, range.to, prior.from, prior.to, span, shared, basis]);
  const rows = stats.sorted.filter((x) => !cat || x.b.category === cat);
  const filters = (
    <div className="scope-options">
      <label>对比基准期</label>
      <Period value={prior} label="选择基准期" change={(v) => set({ start: v.from, end: v.to })} />
      <label>报告来源</label>
      <Filter
        value={basis}
        label="报告来源"
        width="100%"
        options={[
          ['', '全部已登记报告'],
          ['direct', '未通过矩阵汇编'],
          ['matrix', '发布矩阵汇编'],
        ]}
        change={(v) => set({ basis: v })}
      />
      <label>评测领域</label>
      <Filter
        label="评测领域"
        value={cat}
        options={[['', '全部领域'], ...categories.map((x): [string, string] => [x, x])]}
        width="100%"
        change={(v) => set({ category: v })}
      />
      <div className="flex between">
        仅两期均有报告的实验室
        <Switch size="small" checked={shared} onChange={(on) => set({ shared: on ? '1' : '' })} />
      </div>
      <button
        className="link"
        onClick={() =>
          set({ lab: '', category: '', shared: '', basis: '', start: '', end: '', from: '', to: '' })
        }
      >
        重置筛选
      </button>
    </div>
  );
  const controls = (
    <>
      <Filter
        label="筛选实验室"
        value={lab}
        options={[['', '全部实验室'], ...labs.map((l): [string, string] => [l, l])]}
        search
        width={142}
        change={(x) => set({ lab: x })}
      />
      <Period label="选择报告时间" value={range} change={(v) => set({ from: v.from, to: v.to })} />
      <Popover trigger="click" placement="bottomRight" content={filters}>
        <button
          aria-label="更多筛选"
          className={'btn ' + (basis || shared || cat || q('start') ? 'selected' : '')}
        >
          <SlidersHorizontal size={16} />
          筛选
        </button>
      </Popover>
    </>
  );
  return { range, prior, lab, shared, cat, span, basis, rows, stats, controls, categories };
}

function Kpis({ reports }: { reports: ReturnType<typeof statistics>['now'] }) {
  const { boot } = useApp();
  const labs = new Set(reports.map((x) => x.lab));
  const used = new Set(reports.flatMap((x) => x.items));
  return (
    <div className="kpis">
      {[
        {
          label: '收录评测',
          count: boot.benchmarks.length,
          icon: Database,
          help:
            boot.scope === 'open'
              ? fmt(boot.benchmarks.filter((x) => x.count > 0).length) + ' 项包含成绩'
              : used.size + ' 项被报告采用',
          url: '/benchmarks',
          c: 'blue',
        },
        {
          label: '模型成绩',
          count: boot.scores,
          icon: ChartNoAxesCombined,
          help: fmt(boot.models) + ' 个模型标识',
          url: '/scores',
          c: 'jade',
        },
        boot.scope === 'open'
          ? {
              label: '开放来源',
              count: boot.sources.length,
              icon: FileText,
              help: '许可与原作者署名',
              url: '/sources',
              c: 'purple',
            }
          : {
              label: '发布报告',
              count: reports.length,
              icon: FileText,
              help: boot.reports.filter((r) => r.status === 'candidate').length + ' 份候选待复核',
              url: '/reports',
              c: 'purple',
            },
        boot.scope === 'open'
          ? {
              label: '可下载格式',
              count: 3,
              icon: Download,
              help: 'SQLite · CSV · JSONL',
              url: '/sources#downloads',
              c: 'amber',
            }
          : {
              label: 'AI 实验室',
              count: labs.size,
              icon: Building2,
              help: fmt(reports.reduce((n, r) => n + r.items.length, 0)) + ' 次评测采用',
              url: '/labs',
              c: 'amber',
            },
      ].map(({ label, count, icon: Icon, help, url, c }) => (
        <a href={url} key={label} className="panel metric">
          <div className={'symbol ' + c}>
            <Icon size={22} strokeWidth={1.85} />
          </div>
          <div>
            <div className="metric-label">{label}</div>
            <div className="metric-number">{fmt(count)}</div>
            <div className="metric-sub">{help}</div>
          </div>
          <ArrowUpRight size={16} className="metric-arrow" />
        </a>
      ))}
    </div>
  );
}

function LinePanel({
  rows,
  span,
  stats,
}: {
  rows: Stat[];
  span: Span;
  stats: ReturnType<typeof statistics>;
}) {
  const { q, set } = useApp();
  const rank = q('metric') === 'rank';
  const selected = q('lines').split(',').filter(Boolean);
  const active = rows.filter((x) => x.n > 0);
  const defaults = ['terminal_bench', 'hle', 'swe_bench_verified', 'gpqa_diamond', 'livecodebench'];
  const chosen = Array.from(
    new Set([...(selected.length ? selected : defaults), ...active.map((x) => x.b.id)]),
  )
    .map((id) => active.find((r) => r.b.id === id))
    .filter((x): x is Stat => !!x)
    .slice(0, selected.length ? Math.min(6, selected.length) : 5);
  const available = active.map((x) => ({ label: x.b.name, value: x.b.id }));
  const ids = chosen.map((x) => x.b.id);
  return (
    <section className="panel trend">
      <Heading
        title={rank ? '采用排名趋势' : '采用率趋势'}
        hint="按当期独立报告去重。空白区间表示无报告或未上榜。点击图上的点查看评测详情。"
      >
        <Seg
          value={span}
          items={[
            ['quarter', '季度'],
            ['half', '半年'],
            ['year', '年度'],
          ]}
          change={(v) => set({ step: v })}
        />
      </Heading>
      <div className="legend">
        {chosen.map((line, i) => (
          <button
            key={line.b.id}
            onClick={() => chosen.length > 1 && set({ lines: ids.filter((x) => x !== line.b.id).join(',') })}
            aria-label={'隐藏 ' + line.b.name}
            title={'隐藏 ' + line.b.name}
          >
            <i style={{ background: colors[i] }} />
            {line.b.id === 'hle' ? 'HLE' : line.b.name}
          </button>
        ))}
        <Popover
          trigger="click"
          placement="bottom"
          content={
            <div className="chart-select">
              <Seg
                value={rank ? 'rank' : 'rate'}
                items={[
                  ['rate', '采用率'],
                  ['rank', '名次'],
                ]}
                change={(v) => set({ metric: v })}
              />
              <strong>趋势对比 · 最多 6 项</strong>
              <div className="choices">
                {available.map((x) => (
                  <button
                    key={x.value}
                    disabled={
                      (!ids.includes(x.value) && chosen.length >= 6) ||
                      (ids.includes(x.value) && chosen.length === 1)
                    }
                    onClick={() =>
                      set({
                        lines: (ids.includes(x.value)
                          ? ids.filter((id) => id !== x.value)
                          : [...ids, x.value]
                        ).join(','),
                      })
                    }
                  >
                    <span>{x.label}</span>
                    {ids.includes(x.value) && <Check size={16} />}
                  </button>
                ))}
              </div>
              <button className="link" onClick={() => set({ lines: '', metric: '' })}>
                恢复默认
              </button>
            </div>
          }
        >
          <button className="legend-more" aria-label="选择趋势指标与评测">
            <SlidersHorizontal size={14} />
          </button>
        </Popover>
      </div>
      {chosen.length ? (
        <Trend lines={chosen} slots={stats.slots} rank={rank} height={268} />
      ) : (
        <EmptyState text="当前条件下没有可展示的报告" />
      )}
      <div className="chart-note">
        <span>
          {stats.now.length} 份报告 · {new Set(stats.now.map((r) => r.lab)).size} 家实验室
        </span>
        <span>{rank ? '同分并列，未采用不排名' : '采用率 = 采用报告数 / 同期报告数'}</span>
      </div>
    </section>
  );
}
function TopList({ rows, total }: { rows: Stat[]; total: number }) {
  const { open, q, set } = useApp();
  const n = q('top') === '12' ? 12 : 8;
  const list = rows.filter((r) => r.n > 0);
  const share = list
    .slice(0, 12)
    .filter((r) => ['Agent 与工具', '编程与软件工程'].includes(r.b.category)).length;
  const slice = list.filter((r) => (r.rank || 0) <= (list[n - 1]?.rank ?? Infinity));
  return (
    <section className="panel toplist">
      <Heading title="热门评测排行" hint="本期按采用报告数排名，点击查看报告证据。保留末位并列项目。">
        <button className="topselect" onClick={() => set({ top: n === 8 ? '12' : '' })}>
          Top {n} <ChevronDown size={14} />
        </button>
      </Heading>
      {slice.length ? (
        <div className={'bars ' + (slice.length > 8 ? 'compact' : '')}>
          {slice.map(({ b, n, rank, rate }) => (
            <button className="bar-row" key={b.id} onClick={() => open('benchmark', b.id)}>
              <span className={'pos p' + rank}>{rank}</span>
              <span className="bar-name">{b.name}</span>
              <span className="rail">
                <i style={{ width: (rate || 0) + '%' }} />
              </span>
              <span className="bar-val">{pct(rate)}</span>
            </button>
          ))}
        </div>
      ) : (
        <EmptyState />
      )}
      <div className="chart-note">
        <span>
          {list.length >= 12 && list[11].rank !== list[12]?.rank
            ? 'Top 12 中有 ' + share + ' 项为智能体或编程评测'
            : '共 ' + list.length + ' 项 · ' + total + ' 份报告'}
        </span>
        <a className="link flex" href="#details">
          查看明细 <ArrowRight size={14} />
        </a>
      </div>
    </section>
  );
}
function ReportTable({ scope, catalog = false }: { scope: ReturnType<typeof usePeriod>; catalog?: boolean }) {
  const { set, q, open } = useApp();
  const { stats, rows, range, prior, lab, basis } = scope;
  const search = q('q'),
    sort = q('sort', 'rank'),
    direct = q('order', 'desc');
  const filtered = rows.filter(
    (x) => (catalog || x.n || x.previous) && findText(search, x.b.name, x.b.id, x.b.aliases),
  );
  const value = (x: Stat) =>
    sort === 'scores'
      ? x.b.count
      : sort === 'delta'
        ? x.delta
        : sort === 'change'
          ? x.rank && x.oldRank
            ? x.oldRank - x.rank
            : null
          : sort === 'earlier'
            ? x.previous
            : x.n;
  filtered.sort((x, y) => {
    const a = value(x),
      b = value(y);
    return a === b
      ? x.b.name.localeCompare(y.b.name, 'en')
      : a === null
        ? 1
        : b === null
          ? -1
          : direct === 'asc'
            ? a - b
            : b - a;
  });
  const head = (key: string, label: string) => (
    <button
      className={'sort ' + (sort === key ? 'current' : '')}
      onClick={() => set({ sort: key, order: sort === key && direct === 'desc' ? 'asc' : 'desc' })}
    >
      {label}
      <ArrowDownUp size={12} />
    </button>
  );
  function evidence(id: string) {
    const p = new URLSearchParams({ benchmark: id, from: range.from, to: range.to, lab, basis });
    if (scope.shared) {
      p.set('start', prior.from);
      p.set('end', prior.to);
      p.set('shared', '1');
    }
    return '/reports?' + p;
  }
  return (
    <section className="panel report-table" id="details">
      <Heading
        title={catalog ? '全部评测' : '评测采用明细'}
        hint="名次为全部评测中的位置。变化为采用率相对基准期的百分点变化，pp 表示百分点。"
      >
        <Input value={search} placeholder="搜索评测名称或别名" change={(v) => set({ q: v }, true)} />
        {!catalog && (
          <Filter
            label="明细领域"
            value={scope.cat}
            change={(v) => set({ category: v })}
            options={[['', '全部领域'], ...scope.categories.map((c): [string, string] => [c, c])]}
          />
        )}
        {catalog && (
          <Filter
            label="排序方式"
            value={sort}
            change={(v) => set({ sort: v, order: 'desc' })}
            options={[
              ['rank', '按采用数排序'],
              ['scores', '按成绩数排序'],
              ['delta', '按采用率变化排序'],
            ]}
          />
        )}
      </Heading>
      {!catalog && (
        <div className="table-sub">
          本期 {stats.now.length} 份报告　
          <span className="separator" />
          　基准期 {periodLabel(prior)} · {stats.then.length} 份报告
        </div>
      )}
      <Paged items={filtered} size={catalog ? 15 : 12}>
        {(list) => (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>排名</th>
                  <th>评测名称</th>
                  <th>领域</th>
                  <th>{head('rank', '采用报告')}</th>
                  <th>采用率</th>
                  {catalog ? (
                    <>
                      <th>来源</th>
                      <th>{head('scores', '成绩数')}</th>
                    </>
                  ) : (
                    <>
                      <th>{head('delta', '采用率变化')}</th>
                      <th>{head('change', '名次变化')}</th>
                    </>
                  )}
                  <th>趋势</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((row) => (
                  <tr key={row.b.id}>
                    <td>
                      <span className={'pos p' + row.rank}>{row.rank ?? '—'}</span>
                    </td>
                    <td>
                      <BenchButton id={row.b.id} />
                    </td>
                    <td>
                      <Tag domain={row.b.domain} />
                    </td>
                    <td>
                      {row.n ? (
                        <a className="link" href={evidence(row.b.id)}>
                          {row.n} <span className="light">/ {stats.now.length}</span>
                        </a>
                      ) : stats.now.length ? (
                        '0'
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="numeric">{pct(row.rate)}</td>
                    {catalog ? (
                      <>
                        <td>{row.b.sources.length}</td>
                        <td>
                          {row.b.count ? (
                            <a className="link" href={'/scores?benchmark=' + encodeURIComponent(row.b.id)}>
                              {fmt(row.b.count)}
                            </a>
                          ) : (
                            '—'
                          )}
                        </td>
                      </>
                    ) : (
                      <>
                        <td>
                          <Delta value={row.delta} />
                        </td>
                        <td>
                          {row.rank && row.oldRank ? (
                            <Delta value={row.oldRank - row.rank} rank />
                          ) : !stats.then.length || !stats.now.length ? (
                            '—'
                          ) : row.n ? (
                            <span className="new">新入榜</span>
                          ) : (
                            <span className="muted">退出</span>
                          )}
                        </td>
                      </>
                    )}
                    <td>
                      <Spark points={row.series} />
                    </td>
                    <td>
                      {row.b.count ? (
                        <a className="link flex" href={'/scores?benchmark=' + encodeURIComponent(row.b.id)}>
                          成绩
                          <ChevronRight size={14} />
                        </a>
                      ) : (
                        <button className="link flex" onClick={() => open('benchmark', row.b.id)}>
                          详情
                          <ChevronRight size={14} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Paged>
    </section>
  );
}
export function Overview() {
  const { boot } = useApp();
  const scope = usePeriod();
  return (
    <>
      <Title
        name="评测概览"
        description={
          <span className="stamp">
            <i />
            快照更新于 {boot.created.slice(0, 10)}
          </span>
        }
      >
        {!!boot.reports.length && scope.controls}
        <a className="btn primary" href="/sources#downloads">
          <Download size={16} />
          下载数据
        </a>
      </Title>
      <Kpis reports={scope.stats.now} />
      {boot.reports.length ? (
        <>
          <div className="overview-grid">
            <LinePanel {...scope} />
            <TopList rows={scope.rows} total={scope.stats.now.length} />
          </div>
          <ReportTable scope={scope} />
          <Breakdown stats={scope.stats} />
        </>
      ) : (
        <>
          <div className="alert">当前快照仅包含开放数据，报告采用率需要本地研究快照。</div>
          <ReportTable scope={scope} catalog />
        </>
      )}
    </>
  );
}
export function Catalog() {
  const scope = usePeriod();
  const { boot } = useApp();
  return (
    <>
      <Title
        name="评测库"
        description={
          '共 ' +
          fmt(boot.benchmarks.length) +
          ' 项 · ' +
          fmt(boot.benchmarks.filter((b) => b.count).length) +
          ' 项包含模型成绩'
        }
      >
        {!!boot.reports.length && scope.controls}
      </Title>
      <ReportTable scope={scope} catalog />
    </>
  );
}
