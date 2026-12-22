import { useState } from 'react';
import { ArrowRight, ChevronRight, FileText } from 'lucide-react';
import {
  useApp,
  Title,
  Tag,
  BenchButton,
  Heading,
  Paged,
  EmptyState,
  Filter,
  Seg,
  Input,
  Out,
  More,
  useJSON,
} from './common';
import { findText, frequencies, full, inPeriod, statistics, baseline } from '@/lib/stats';
import { reportKinds, fmt, pct } from '@/lib/constants';
import { Graph, textStyle, tip, Trend } from './charts';
import type { Details, DocumentRow } from '@/lib/types';
import { SourceDetail } from './sources';

function Evidence({ row }: { row: DocumentRow }) {
  return row.status === 'candidate' ? (
    <span className="tag amber">待复核</span>
  ) : row.status === 'reviewed' ? (
    <span className="tag jade">已复核</span>
  ) : row.compiled_from ? (
    <span className="tag purple">矩阵汇编</span>
  ) : (
    <span className="tag blue">原登记表</span>
  );
}
function Rows({ rows, compact = false }: { rows: DocumentRow[]; compact?: boolean }) {
  const { open } = useApp();
  return (
    <Paged items={rows} size={compact ? 7 : 14}>
      {(list) =>
        compact ? (
          <div>
            {list.map((r) => (
              <button className="doc-link" key={r.id} onClick={() => open('report', r.id)}>
                <FileText size={17} />
                <span>
                  <b>{r.model}</b>
                  <small>
                    {r.lab} · {r.published}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>模型 / 报告</th>
                  <th>实验室</th>
                  <th>发布日期</th>
                  <th>文档类型</th>
                  <th>评测数</th>
                  <th>证据</th>
                  <th>来源</th>
                </tr>
              </thead>
              <tbody>
                {list.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button className="bench-link" onClick={() => open('report', r.id)}>
                        {r.model}
                      </button>
                    </td>
                    <td>
                      <button className="link" onClick={() => open('lab', r.lab)}>
                        {r.lab}
                      </button>
                    </td>
                    <td>{r.published}</td>
                    <td>{reportKinds[r.kind] || r.kind}</td>
                    <td>{r.items.length}</td>
                    <td>
                      <Evidence row={r} />
                    </td>
                    <td>
                      <Out url={r.url}>原文</Out>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      }
    </Paged>
  );
}
export function Reports() {
  const { boot, q, set, byId } = useApp();
  const status = q('status', 'reference'),
    lab = q('lab'),
    bench = q('benchmark'),
    word = q('q'),
    from = q('from'),
    to = q('to'),
    basis = q('basis');
  let all = boot.reports.filter(
    (r) =>
      (status === 'all' || (status === 'candidate' ? r.status === 'candidate' : r.status !== 'candidate')) &&
      (!lab || r.lab === lab) &&
      (!basis || (basis === 'direct' ? !r.compiled_from : !!r.compiled_from)),
  );
  if (q('shared') === '1') {
    const labs = new Set(inPeriod(all, { from: q('start'), to: q('end') }).map((r) => r.lab));
    all = all.filter((r) => labs.has(r.lab));
  }
  const slice = all.filter(
    (r) =>
      (!from || r.published >= from) &&
      (!to || r.published <= to) &&
      findText(word, r.model, r.lab, r.published),
  );
  const selected = slice.filter((r) => !bench || r.items.includes(bench));
  const labs = [...new Set(boot.reports.map((r) => r.lab))].sort();
  return (
    <>
      <Title name="发布报告" description="按报告发布日期排序 · 自动抽取的候选报告不参与采用率统计">
        <Seg
          value={status}
          items={[
            ['reference', '统计样本'],
            ['candidate', '候选待复核'],
            ['all', '全部报告'],
          ]}
          change={(v) => set({ status: v })}
        />
      </Title>
      <section className="panel">
        <Heading
          title={
            bench
              ? (byId.get(bench)?.name || bench) + ' · ' + selected.length + ' / ' + slice.length + ' 份'
              : selected.length + ' 份报告'
          }
        >
          <Input value={word} change={(v) => set({ q: v }, true)} placeholder="搜索模型、机构、日期" />
          <Filter
            label="实验室"
            value={lab}
            change={(v) => set({ lab: v })}
            options={[['', '全部实验室'], ...labs.map((x): [string, string] => [x, x])]}
            search
          />
          <Filter
            label="评测名称"
            width={210}
            value={bench}
            change={(v) => set({ benchmark: v })}
            options={[
              ['', '所有评测'],
              ...[...new Set(boot.reports.flatMap((x) => x.items))]
                .map((id): [string, string] => [id, byId.get(id)?.name || id])
                .sort((a, b) => a[1].localeCompare(b[1])),
            ]}
            search
          />
        </Heading>
        {(from || bench || basis || lab) && (
          <div className="table-sub flex">
            {from && from + ' 至 ' + to}
            {basis === 'matrix' ? ' · 仅矩阵汇编' : basis === 'direct' ? ' · 未通过矩阵汇编' : ''}
            {bench && (
              <button className="link" onClick={() => set({ benchmark: '' })}>
                查看分母全部报告
              </button>
            )}
            <a className="link" href="/reports">
              清空筛选
            </a>
          </div>
        )}
        <Rows rows={selected} />
      </section>
    </>
  );
}

function LabRows({ lab }: { lab: string }) {
  const { boot, open } = useApp();
  const rows = boot.reports.filter((r) => r.lab === lab && r.status !== 'candidate');
  const candidates = boot.reports.filter((r) => r.lab === lab && r.status === 'candidate');
  const counts = frequencies(rows);
  return (
    <>
      <h2>{lab}</h2>
      <p className="muted">
        {rows.length} 份统计报告 · {Object.keys(counts.map).length} 项评测 · {candidates.length} 份候选
      </p>
      {rows.length > 0 && (
        <>
          <h3>最常采用的评测</h3>
          {Object.keys(counts.map)
            .sort((a, b) => counts.map[b] - counts.map[a])
            .slice(0, 8)
            .map((id) => (
              <div key={id} className="lab-row">
                <BenchButton id={id} />
                <span>
                  {counts.map[id]} / {rows.length}
                </span>
              </div>
            ))}
          <h3>已登记报告</h3>
          <Rows rows={rows} compact />
        </>
      )}
      {!!candidates.length && (
        <>
          <h3>待复核</h3>
          <Rows rows={candidates} compact />
        </>
      )}
    </>
  );
}
export function Labs() {
  const { boot, open, byId } = useApp();
  const [word, search] = useState('');
  const reports = boot.reports.filter((r) => r.status !== 'candidate');
  const groups = [...Map.groupBy(reports, (r) => r.lab)].sort((a, b) => b[1].length - a[1].length);
  const entries = groups.filter(([k]) => findText(word, k));
  const totals = frequencies(reports);
  const ids = Object.keys(totals.map)
    .sort((a, b) => totals.map[b] - totals.map[a])
    .slice(0, 12);
  const names = ids.map((id) => (id === 'hle' ? 'HLE' : byId.get(id)!.name));
  const data = entries.flatMap(([, rows], y) => {
    const f = frequencies(rows);
    return ids.map((k, x) => [x, y, Math.round(((f.map[k] || 0) / f.n) * 100)]);
  });
  return (
    <>
      <Title name="AI 实验室" description={groups.length + ' 家机构 · ' + reports.length + ' 份统计报告'}>
        <Input value={word} placeholder="搜索实验室" change={search} />
      </Title>
      {entries.length ? (
        <>
          <section className="panel heat">
            <Heading
              title="各实验室的评测采用率"
              hint="分母为每家机构在统计样本中的报告数。选择格子查看实验室的报告。"
            />
            <div className="table-wrap">
              <div style={{ minWidth: 880 }}>
                <Graph
                  title="各实验室热门评测采用率热力图"
                  height={38 * entries.length + 135}
                  onPoint={(_, i) => open('lab', entries[Math.floor(i / ids.length)][0])}
                  option={{
                    grid: { top: 93, right: 26, bottom: 24, left: 162 },
                    tooltip: {
                      ...tip,
                      formatter: (p: { data: number[] }) => {
                        const [x, y, v] = p.data;
                        return entries[y][0] + ' · ' + names[x] + '    ' + v + '%';
                      },
                    },
                    xAxis: {
                      type: 'category',
                      position: 'top',
                      data: names,
                      axisLabel: { ...textStyle, interval: 0, rotate: 30, margin: 14 },
                      axisTick: { show: false },
                      axisLine: { show: false },
                    },
                    yAxis: {
                      type: 'category',
                      inverse: true,
                      data: entries.map((x) => x[0]),
                      axisLabel: { ...textStyle, interval: 0 },
                      axisTick: { show: false },
                      axisLine: { show: false },
                    },
                    visualMap: {
                      min: 0,
                      max: 100,
                      show: false,
                      inRange: { color: ['#f1f5fc', '#bcd6ff', '#80b1fe', '#497ff3', '#2758d5'] },
                    },
                    series: [
                      {
                        type: 'heatmap',
                        data: data.map((d) => ({
                          value: d,
                          label: { color: d[2] >= 65 ? '#fff' : '#30466a' },
                        })),
                        label: {
                          show: true,
                          fontSize: 11,
                          formatter: (v: { data: { value: number[] } }) => v.data.value[2] + '%',
                        },
                        itemStyle: { borderColor: '#fff', borderWidth: 3, borderRadius: 6 },
                      },
                    ],
                  }}
                />
              </div>
            </div>
          </section>
          <section className="panel">
            <Heading title="实验室报告覆盖" />
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>实验室</th>
                    <th>报告数</th>
                    <th>评测项</th>
                    <th>最近发布</th>
                    <th>近期模型</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {entries.map(([name, rows]) => (
                    <tr key={name}>
                      <td>
                        <button className="bench-link" onClick={() => open('lab', name)}>
                          {name}
                        </button>
                      </td>
                      <td>{rows.length}</td>
                      <td>{new Set(rows.flatMap((r) => r.items)).size}</td>
                      <td>{rows[0].published}</td>
                      <td>{rows[0].model}</td>
                      <td>
                        <More href={'/reports?lab=' + encodeURIComponent(name)}>报告</More>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <section className="panel">
          <EmptyState />
        </section>
      )}
    </>
  );
}

export function Inspector({ type, id }: { type: string; id: string }) {
  const { boot, byId, open, q } = useApp();
  const { data, waiting } = useJSON<Details>(
    type === 'lab' || type === 'source' ? '' : '/api/detail?' + new URLSearchParams({ type, id }),
  );
  const doc = boot.reports.find((r) => r.id === id);
  const b = byId.get(id);
  const [mode, setMode] = useState('rate');
  const range = { from: q('from', full.from), to: q('to', full.to) };
  const isFull = range.from === full.from && range.to === full.to && !q('lab') && !q('basis') && !q('shared');
  const reference = boot.reports.filter(
    (r) =>
      r.status !== 'candidate' &&
      (!q('lab') || r.lab === q('lab')) &&
      (!q('basis') || (q('basis') === 'direct' ? !r.compiled_from : !!r.compiled_from)),
  );
  const stats = b
    ? statistics(
        boot.benchmarks,
        reference,
        range,
        { from: q('start', baseline.from), to: q('end', baseline.to) },
        isFull ? 'half' : 'quarter',
        q('shared') === '1',
      )
    : null;
  if (type === 'source') return <SourceDetail id={id} />;
  if (type === 'lab')
    return (
      <div className="inspect">
        <LabRows lab={id} />
      </div>
    );
  if (type === 'report' && doc)
    return (
      <div className="inspect">
        <div className="flex">
          <Evidence row={doc} />
          <span>{reportKinds[doc.kind] || doc.kind}</span>
        </div>
        <h2>{doc.model}</h2>
        <div className="muted">
          {doc.lab} · {doc.published}
        </div>
        <div className="actions">
          <Out url={doc.url}>查看报告原文</Out>
          <Out url={doc.compiled_from}>汇编来源</Out>
          <button className="link" onClick={() => open('source', doc.source)}>
            数据署名
          </button>
        </div>
        {doc.status === 'candidate' && <div className="alert">由模型卡自动抽取，暂不计入报告采用率。</div>}
        <h3>{doc.items.length} 项评测</h3>
        {doc.items.map((item) => (
          <div className="lab-row" key={item}>
            <BenchButton id={item} />
            <span className="muted">
              {doc.tracker.includes(item)
                ? '追踪表转录'
                : data?.locations?.find((x) => x.benchmark === item)?.locator}
            </span>
          </div>
        ))}
        {!doc.items.length && <EmptyState text="没有识别到明确的评测表格" />}
      </div>
    );
  if (!b || !stats) return <EmptyState />;
  const row = stats.sorted.find((x) => x.b.id === b.id)!;
  const rows = stats.now.filter((r) => r.items.includes(id));
  return (
    <div className="inspect">
      <Tag domain={b.domain} />
      <h2>{b.name}</h2>
      {b.aliases && <p className="muted">{b.aliases}</p>}
      <div className="actions">
        {b.count > 0 && (
          <a className="btn primary" href={'/scores?benchmark=' + encodeURIComponent(b.id)}>
            查看 {fmt(b.count)} 条成绩 <ArrowRight size={14} />
          </a>
        )}
        <Out url={b.url}>评测主页</Out>
      </div>
      <div className="summary-line">
        <span>
          {isFull ? '全期' : '筛选期'}排名<b>{row.rank ? '#' + row.rank : '—'}</b>
        </span>
        <span>
          采用率<b>{pct(row.rate)}</b>
        </span>
        <span>
          采用报告
          <b>
            {row.n} / {stats.now.length}
          </b>
        </span>
      </div>
      {!!rows.length && (
        <>
          <div className="flex between">
            <h3>{isFull ? '全期变化' : range.from + ' 至 ' + range.to}</h3>
            <Seg
              value={mode}
              items={[
                ['rate', '采用率'],
                ['rank', '排名'],
              ]}
              change={setMode}
            />
          </div>
          <Trend lines={[row]} slots={stats.slots} height={194} rank={mode === 'rank'} />
        </>
      )}
      {data?.description && <div className="desc">{data.description}</div>}
      <h3>来源与署名</h3>
      {data
        ? data.catalog?.map((c) => (
            <div className="lab-row" key={c.source + c.url + c.original_name}>
              <button className="link" onClick={() => open('source', c.source)}>
                {boot.sources.find((s) => s.id === c.source)?.name}
              </button>
              <Out url={c.url}>原始条目</Out>
            </div>
          ))
        : waiting}
      <h3>采用报告 · {rows.length} 份</h3>
      <Rows rows={rows} compact />
      <a
        className="link"
        href={
          'https://github.com/AllenDEricDAlexander/AI-Benchmark-Vision/issues/new?title=' +
          encodeURIComponent('评测信息更正 · ' + b.name)
        }
        target="_blank"
        rel="noreferrer"
      >
        反馈数据问题 ↗
      </a>
    </div>
  );
}
