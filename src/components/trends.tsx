import { useMemo, useState } from 'react';
import { Modal, Popover, Switch, Tooltip } from 'antd';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Info,
  Check,
  Plus,
  CalendarDays,
  Table2,
} from 'lucide-react';
import { colors, fmt } from '@/lib/constants';
import {
  makeTimeline,
  seriesRows,
  groupChoices,
  switchGroups,
  modelId,
  type TrendPoint,
  type TrendData,
  type Grain,
  type DateBasis,
  type Identified,
  type Instrument,
  type GroupBy,
} from '@/lib/trends';
import { findText } from '@/lib/stats';
import { EmptyState, Title, Heading, Seg, useApp, Filter, Input, Out, Paged, useJSON } from './common';
import { ModelChart, numberLabel, isPct, scale, compact, type Line } from './trend-chart';
import './trends.css';

const basisNames: Record<DateBasis, string> = {
  release: '模型发布日',
  record: '评测记录日',
  arena: 'Arena 月榜',
};

function GroupPicker({
  group,
  keys,
  choices,
  rows,
}: {
  group: GroupBy;
  keys: string[];
  choices: string[];
  rows: Identified[];
}) {
  const { set } = useApp();
  const [search, change] = useState('');
  const shown = [...new Set([...choices.slice(0, 6), ...keys])];
  const toggle = (k: string) => {
    const next = keys.includes(k) ? keys.filter((v) => v !== k) : [...keys, k];
    if (next.length > 0 && next.length <= 4) set({ lines: next.join('|') });
  };
  return (
    <div className="series-pick">
      <Seg
        value={group}
        items={[
          ['family', '模型系列'],
          ['vendor', '厂商'],
        ]}
        change={(v) => {
          const mapped = switchGroups(rows, group, keys);
          set({ group: v, lines: mapped.join('|'), focus: mapped[0] || '' });
        }}
      />
      {!choices.length ? (
        <span className="muted">来源未标明厂商，请切换到模型系列。</span>
      ) : (
        <div className="series-presets">
          {shown.map((k) => {
            const i = keys.indexOf(k);
            return (
              <button
                key={k}
                aria-pressed={i >= 0}
                aria-label={k}
                className="series-chip"
                onClick={() => toggle(k)}
                disabled={i < 0 && keys.length >= 4}
                style={
                  i < 0
                    ? {}
                    : { color: colors[i], borderColor: colors[i] + '69', background: colors[i] + '0a' }
                }
              >
                {i >= 0 ? <i style={{ background: colors[i] }} /> : <Plus size={13} />}
                <span>{k}</span>
              </button>
            );
          })}
          <Popover
            trigger="click"
            placement="bottomRight"
            content={
              <div className="chart-select">
                <Input
                  value={search}
                  change={change}
                  placeholder={group === 'family' ? '搜索系列' : '搜索厂商'}
                />
                <div className="choices">
                  {choices
                    .filter((k) => findText(search, k))
                    .map((k) => (
                      <button
                        disabled={!keys.includes(k) && keys.length === 4}
                        key={k}
                        onClick={() => toggle(k)}
                      >
                        <span>{k}</span>
                        {keys.includes(k) && <Check size={15} />}
                      </button>
                    ))}
                </div>
                <div className="muted">同时比较 1–4 组</div>
              </div>
            }
          >
            <button className="series-chip">
              更多
              <ChevronDown size={13} />
            </button>
          </Popover>
        </div>
      )}
    </div>
  );
}

function changeText(n: number, unit: string) {
  const rounded = scale(n, unit);
  return (rounded > 0 ? '+' : '') + rounded.toFixed(2) + (isPct(unit) ? ' 个百分点' : '');
}
function Focus({
  lines,
  period,
  unit,
  mean,
  select,
}: {
  lines: Line[];
  period: TrendPoint;
  unit: string;
  mean: boolean;
  select: (p: TrendPoint) => void;
}) {
  const active = lines.find((l) => l.key === period.key)!;
  const idx = active.points.indexOf(period),
    prev = active.points[idx - 1];
  const tone = colors[lines.indexOf(active)];
  const multi = active.points.findLast((p) => p.models.length > 1);
  const [expanded, more] = useState(false);
  const [records, showRecords] = useState(false);
  const count = period.models.reduce((n, m) => n + m.samples.length, 0);
  return (
    <aside className="series-focus" aria-live="polite">
      <div className="focus-head">
        <span>
          <CalendarDays size={15} />
          {period.period}
        </span>
        <div className="flex">
          <button className="mini" aria-label="上一期" disabled={!prev} onClick={() => select(prev)}>
            <ChevronLeft size={15} />
          </button>
          <button
            className="mini"
            aria-label="下一期"
            disabled={idx >= active.points.length - 1}
            onClick={() => select(active.points[idx + 1])}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>
      <div className="series-key">
        <i style={{ background: tone }} />
        {period.key} · {mean ? '型号均值' : '当期最佳'}
      </div>
      <div className="focus-stat">
        <strong>{numberLabel(period.value, unit)}</strong>
        {prev && <span>较上期 {changeText(period.value - prev.value, unit)}</span>}
      </div>
      <div className="focus-label">
        {period.models.length} 个型号 ·{' '}
        <button className="link" onClick={() => showRecords(true)}>
          {count} 条实测记录
          <ChevronRight size={13} />
        </button>
      </div>
      <Modal
        open={records}
        onCancel={() => showRecords(false)}
        title={period.key + ' · ' + period.period + ' · ' + count + ' 条实测记录'}
        width={930}
        footer={null}
      >
        <div className="record-view">
          <ConfigList point={period} unit={unit} />
        </div>
      </Modal>
      <div className="focus-list">
        {period.models.slice(0, expanded ? undefined : 5).map(({ run, samples }) => (
          <div key={run.id}>
            <div className="focus-model">
              <a href={run.url} title={run.model} target="_blank" rel="noreferrer">
                {run.label}
              </a>
              <b>{numberLabel(run.value, unit)}</b>
            </div>
            <div className="focus-detail">
              {run.vendor}
              {run.config && ' · ' + run.config}
              {samples.length > 1 && ' · ' + samples.length + ' 条取最佳'}
              {run.rank != null && ' · 原榜 #' + run.rank}
            </div>
          </div>
        ))}
      </div>
      {period.models.length > 5 && (
        <button className="link" onClick={() => more((v) => !v)}>
          {expanded ? '收起' : '展开其余 ' + (period.models.length - 5) + ' 个型号'}
        </button>
      )}
      {prev && (
        <button className="focus-prev" onClick={() => select(prev)}>
          <span>上期 · {prev.period}</span>
          <span className="focus-model">
            {mean ? prev.models.length + ' 个型号均值' : compact(prev.models[0].run.label)}
            <b>{numberLabel(prev.value, unit)}</b>
          </span>
        </button>
      )}
      {period.models.length === 1 && multi && (
        <button className="link jump-multi" onClick={() => select(multi)}>
          查看最近的多型号期
          <ChevronRight size={13} />
        </button>
      )}
      {active.points.length === 1 && <div className="focus-empty">只有一期数据，仅显示实测点。</div>}
    </aside>
  );
}

function DetailTable({
  lines,
  unit,
  choose,
  mean,
}: {
  lines: Line[];
  unit: string;
  choose: (p: TrendPoint) => void;
  mean: boolean;
}) {
  const [search, change] = useState('');
  const [detail, expand] = useState('');
  const points = useMemo(
    () =>
      lines
        .flatMap((line) => line.points)
        .sort((a, b) => b.period.localeCompare(a.period))
        .filter((p) =>
          findText(search, p.key, p.period, ...p.models.flatMap((m) => m.samples.map((r) => r.model))),
        ),
    [lines, search],
  );
  return (
    <section className="panel trend-data">
      <Heading title="各期型号与成绩" hint="展开一期可查看所有配置、日期、原始分数与数据来源。">
        <Input value={search} change={change} placeholder="搜索型号、系列或时间" />
      </Heading>
      <Paged items={points} size={10}>
        {(page) => (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>对比组</th>
                  <th>型号数</th>
                  <th>{mean ? '型号均值' : '当期最佳'}</th>
                  <th>最佳型号</th>
                  <th>实测范围</th>
                  <th>全部配置</th>
                </tr>
              </thead>
              <tbody>
                {page.map((p) => {
                  const k = p.key + p.period,
                    first = p.models[0].run,
                    values = p.models.map((m) => m.run.value);
                  const opened = detail === k;
                  return (
                    <PeriodRow
                      key={k}
                      point={p}
                      unit={unit}
                      open={opened}
                      onClick={() => {
                        expand(opened ? '' : k);
                        if (!opened) choose(p);
                      }}
                    >
                      <td>{p.period}</td>
                      <td>
                        <span className="series-key">
                          <i style={{ background: colors[lines.findIndex((l) => l.key === p.key)] }} />
                          {p.key}
                        </span>
                      </td>
                      <td>{p.models.length}</td>
                      <td>
                        <b>{numberLabel(p.value, unit)}</b>
                      </td>
                      <td className="wrap">{first.label}</td>
                      <td>
                        {p.models.length > 1
                          ? numberLabel(Math.min(...values), unit) +
                            ' – ' +
                            numberLabel(Math.max(...values), unit)
                          : '—'}
                      </td>
                    </PeriodRow>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Paged>
    </section>
  );
}
function PeriodRow({
  children,
  open,
  onClick,
  point,
  unit,
}: {
  children: React.ReactNode;
  unit: string;
  open: boolean;
  onClick: () => void;
  point: TrendPoint;
}) {
  return (
    <>
      <tr>
        {children}
        <td>
          <button className="link flex" aria-expanded={open} onClick={onClick}>
            {open ? '收起' : '展开'}
            <ChevronDown size={14} />
          </button>
        </td>
      </tr>
      {open && (
        <tr className="config-row">
          <td colSpan={7}>
            <ConfigList point={point} unit={unit} />
          </td>
        </tr>
      )}
    </>
  );
}

function ConfigList({ point, unit }: { point: TrendPoint; unit: string }) {
  return (
    <div className="config-list">
      {point.models.flatMap((m) =>
        m.samples.map((r) => (
          <div key={r.id}>
            <b>{r.model}</b>
            <span>{r.released ? '发布 ' + r.released : r.rank != null ? '原榜 #' + r.rank : r.vendor}</span>
            <span>{r.reported ? '记录 ' + r.reported : '—'}</span>
            <span title={'原值 ' + r.value}>
              {numberLabel(r.value, unit)} {unit === 'proportion' && <small>（{r.value.toFixed(4)}）</small>}
            </span>
            <Out url={r.url}>原始数据</Out>
          </div>
        )),
      )}
    </div>
  );
}

function ChartBody({
  data,
  groupInfo: g,
  samples,
}: {
  data: TrendData;
  groupInfo: Instrument;
  samples: Identified[];
}) {
  const { boot, q, set, byId, open } = useApp();
  const arena = data.basis === 'arena';
  const group: GroupBy = q('group') === 'vendor' ? 'vendor' : 'family';
  const mean = q('agg') === 'mean',
    showModels = q('dots') !== 'hide';
  const grain: Grain = arena
    ? 'month'
    : ['month', 'quarter', 'year'].includes(q('step'))
      ? (q('step') as Grain)
      : 'day';
  const choices = useMemo(() => groupChoices(samples, group), [samples, group]);
  const requested = q('lines');
  const keys = useMemo(() => {
    const selected = [...new Set(requested.split('|').filter((name) => choices.includes(name)))].slice(0, 4);
    return selected.length ? selected : choices.slice(0, 1);
  }, [requested, choices]);
  const profile = q('profile'),
    year = q('year');
  const filtered = useMemo(
    () =>
      samples.filter(
        (r) =>
          keys.includes(r[group]) &&
          (!year || r.date.startsWith(year)) &&
          (!profile || (r.config || 'default') === profile),
      ),
    [samples, keys, group, year, profile],
  );
  const lines = useMemo(
    () =>
      makeTimeline(filtered, { group, keys, grain, aggregation: mean ? 'mean' : 'best', lower: !!g.lower }),
    [filtered, group, keys, grain, mean, g.lower],
  );
  const available = lines.filter((l) => l.points.length);
  const activeLine = available.find((l) => l.key === q('focus')) || available[0];
  const active = activeLine?.points.find((p) => p.period === q('period')) || activeLine?.points.at(-1);
  const select = (point: TrendPoint) => set({ focus: point.key, period: point.period }, true);
  const ranked = byId.get(g.benchmark);
  const home = boot.sources.find((s) => s.id === g.source);
  const back = new URLSearchParams({ benchmark: g.benchmark, source: g.source, protocol: g.protocol });
  const versions = useMemo(() => new Set(filtered.map(modelId)).size, [filtered]);
  const span = filtered.length ? filtered[0].date + ' — ' + filtered[filtered.length - 1].date + ' · ' : '';
  return (
    <>
      <GroupPicker rows={samples} group={group} keys={keys} choices={choices} />
      <section className="panel evolution">
        <div className="evolution-main">
          <div className="graph-title">
            <h2>
              {ranked?.name}{' '}
              <span>· {arena ? '用户偏好分' : g.metric === 'Mean score' ? '平均得分' : g.metric}</span>
            </h2>
            {!arena && (
              <Seg
                items={[
                  ['day', '逐日'],
                  ['month', '月度'],
                  ['quarter', '季度'],
                  ['year', '年度'],
                ]}
                value={grain}
                change={(v) => set({ step: v, period: '' })}
              />
            )}
          </div>
          <div className="line-legend">
            {lines.map((line, i) => (
              <button
                key={line.key}
                onClick={() => {
                  const last = line.points.at(-1);
                  if (last) select(last);
                }}
                disabled={!line.points.length}
                aria-label={line.key + ' 的最新一期'}
              >
                <i style={{ background: colors[i] }} />
                {line.key}{' '}
                <span>
                  {line.points.length} 期{lines.length === 1 && ' · ' + fmt(versions) + ' 个型号'}
                </span>
              </button>
            ))}
            <label>
              <Switch size="small" checked={showModels} onChange={(v) => set({ dots: v ? '' : 'hide' })} />
              各型号散点
            </label>
          </div>
          {active ? (
            <ModelChart
              lines={lines}
              unit={g.unit}
              grain={grain}
              active={active}
              onSelect={select}
              showModels={showModels}
              mean={mean}
            />
          ) : (
            <EmptyState text="当前条件下没有带日期的可比成绩" />
          )}
          <div className="chart-note">
            <span>
              {span}
              {fmt(filtered.length)} 条记录
            </span>
            <span>{g.lower ? '越低越好' : '越高越好'} · 每期每个型号取最佳成绩</span>
          </div>
        </div>
        {active ? (
          <Focus
            key={active.key + active.period}
            lines={lines}
            period={active}
            mean={mean}
            unit={g.unit}
            select={select}
          />
        ) : (
          <aside className="series-focus">
            <button
              className="btn"
              onClick={() => set({ year: '', profile: '', lines: '', group: '', focus: '', period: '' })}
            >
              重置条件
            </button>
          </aside>
        )}
      </section>
      <div className="evolution-source">
        <div className="source-line">
          <button className="link" onClick={() => open('source', g.source)}>
            {arena ? 'Arena 最新榜' : home?.name}
          </button>
          {arena && boot.sources.some((x) => x.id === 'arena_history') && (
            <button className="link" onClick={() => open('source', 'arena_history')}>
              历史月榜
            </button>
          )}
          {!arena && (
            <span>
              {g.dated}/{g.total} 条有{data.basis === 'release' ? '发布' : '记录'}日期
            </span>
          )}
          <a className="link flex" href={'/scores?' + back}>
            <Table2 size={14} />
            查看排行
          </a>
        </div>
        <p>
          {arena
            ? '每月取最后一期公开总榜，最新月可能未结束。榜单模型、投票与评分方法会变化，分值仅表示当期偏好。'
            : data.basis === 'release'
              ? '按模型版本的发布日期排列。评测时间与发布日期可能不同，跨代比较需留意推理配置。'
              : '按来源记录日期排列，包含补测与不同提交时间。'}
          {mean ? ' 每个型号等权计算均值。' : ' 折线连接各期最佳成绩。'}
        </p>
      </div>
      <DetailTable lines={lines} unit={g.unit} choose={select} mean={mean} />
    </>
  );
}
function protocolTitle(i: Instrument, name: string) {
  const metric = i.metric === 'Mean score' ? '平均得分' : i.metric;
  if (i.source === 'epoch') {
    return ['Epoch AI', i.version === 'Epoch evaluation' ? '内部评测' : i.version, metric].join(' · ');
  }
  const title = i.title.startsWith(name + ' · ') ? i.title.slice(name.length + 3) : i.title;
  const version = i.version && ![name, title].some((t) => t.includes(i.version)) ? i.version : '';
  return [name, version, metric, title].filter(Boolean).join(' · ');
}
function Instruments({ data }: { data: TrendData }) {
  const { boot, q, set, byId } = useApp();
  const { instruments, selected: g } = data;
  const arena = data.basis === 'arena';
  const benchmark = g?.benchmark || q('benchmark');
  const rows = useMemo(() => seriesRows(data.rows), [data.rows]);
  const years = useMemo(() => [...new Set(rows.map((r) => r.date.slice(0, 4)))].sort().reverse(), [rows]);
  const profiles = useMemo(() => [...new Set(rows.map((r) => r.config || 'default'))].sort(), [rows]);
  const groups = instruments.filter((x) => x.benchmark === benchmark);
  const srcNames = new Map(boot.sources.map((s) => [s.id, s.name]));
  const choices = Array.from(new Set(instruments.map((i) => i.benchmark)));
  const reset = { profile: '', year: '', period: '', focus: '' };
  if (!instruments.length)
    return (
      <section className="panel">
        <EmptyState text="当前快照尚无此口径的带日期成绩" />
      </section>
    );
  return (
    <>
      <section className="panel instrument-controls">
        {!arena && (
          <>
            <div className="filter-field">
              <b>评测项目</b>
              <Filter
                label="趋势评测项目"
                search
                width="100%"
                value={benchmark}
                options={choices.map((b) => [b, byId.get(b)?.name || b])}
                change={(v) => set({ ...reset, benchmark: v, protocol: '' })}
              />
            </div>
            {groups.length > 0 && (
              <div className="filter-field protocol-select">
                <b>数据源与评测协议</b>
                <Filter
                  label="趋势数据协议"
                  search
                  width="100%"
                  value={g?.protocol || ''}
                  options={groups.map((i) => [
                    i.protocol,
                    protocolTitle(i, srcNames.get(i.source) ?? i.source),
                  ])}
                  change={(v) => set({ ...reset, protocol: v })}
                />
              </div>
            )}
          </>
        )}
        {arena && (
          <div className="filter-field">
            <b>偏好榜单</b>
            <strong>Arena Text · Overall</strong>
          </div>
        )}
        <div className="filter-field time-select">
          <b>时间范围</b>
          <Filter
            label="趋势时间范围"
            width="100%"
            value={q('year')}
            options={[['', '全部年份'], ...years.map((y): [string, string] => [y, y + ' 年'])]}
            change={(v) => set({ year: v, period: '' })}
          />
        </div>
        {profiles.length > 1 && (
          <div className="filter-field profile-select">
            <b>推理配置</b>
            <Filter
              label="推理配置"
              width="100%"
              value={q('profile')}
              options={[
                ['', '全部配置'],
                ...profiles.map((p): [string, string] => [p, p === 'default' ? '无配置后缀' : p]),
              ]}
              change={(v) => set({ profile: v })}
            />
          </div>
        )}
        <div className="filter-field">
          <b>
            折线统计{' '}
            <Tooltip title="同一型号的多档配置先取最佳。若有多个型号，可选当期最佳成绩或各型号等权均值。">
              <Info size={14} />
            </Tooltip>
          </b>
          <Seg
            items={[
              ['', '当期最佳'],
              ['mean', '型号均值'],
            ]}
            value={q('agg')}
            change={(v) => set({ agg: v })}
          />
        </div>
      </section>
      {g ? (
        <ChartBody
          key={g.protocol + data.basis + q('step') + q('group') + q('year') + q('profile')}
          data={data}
          groupInfo={g}
          samples={rows}
        />
      ) : (
        <section className="panel">
          <EmptyState text="这组评测没有对应日期或协议" />
          <div className="center">
            <button className="btn" onClick={() => set({ ...reset, benchmark: '', protocol: '' })}>
              恢复默认评测
            </button>
          </div>
        </section>
      )}
    </>
  );
}
export function TrendsPage() {
  const { q, set } = useApp();
  const basis: DateBasis = q('basis') === 'arena' ? 'arena' : q('basis') === 'record' ? 'record' : 'release';
  const query = new URLSearchParams({ basis, benchmark: q('benchmark'), protocol: q('protocol') });
  const { data, waiting } = useJSON<TrendData>('/api/trends?' + query);
  function switchBasis(v: string) {
    if (v === basis) return;
    const keep = data?.selected?.source === 'epoch' && v !== 'arena';
    set({
      basis: v,
      benchmark: keep ? q('benchmark') : '',
      protocol: keep ? q('protocol') : '',
      profile: '',
      step: '',
      year: '',
      period: '',
      focus: '',
    });
  }
  return (
    <div className="model-trends">
      <Title name="模型趋势">
        <Seg items={Object.entries(basisNames)} value={basis} change={switchBasis} />
      </Title>
      {data ? <Instruments data={data} /> : <section className="panel">{waiting}</section>}
    </div>
  );
}
