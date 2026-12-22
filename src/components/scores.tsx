import { useState, useMemo } from 'react';
import {
  ChartSpline,
  ArrowDownNarrowWide,
  ArrowUpNarrowWide,
  Scale,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Checkbox, Tooltip, Modal } from 'antd';
import type { Result, Group, Scores, Comparison } from '@/lib/types';
import { kinds, colors, fmt } from '@/lib/constants';
import { findText } from '@/lib/stats';
import { EmptyState, Title, Heading, Filter, Input, Out, Paged, useApp, useJSON, Tag, Seg } from './common';
import { Graph, tip, textStyle } from './charts';

function formatted(value: number, unit: string) {
  const decimals = unit === 'proportion' ? value * 100 : value;
  const digits = decimals !== 0 && Math.abs(decimals) < 0.001 ? 6 : 3;
  return (
    decimals.toLocaleString('en-US', { maximumFractionDigits: digits }) +
    (['percent', 'percentage', '%', 'proportion'].includes(unit)
      ? '%'
      : ['score', 'points', 'source score', 'original', 'reported_scale', 'index', 'ratio'].includes(unit)
        ? ''
        : ' ' + unit)
  );
}
function scoreGroup(g: Group) {
  return [g.comparable ? '可比' : '明细', g.metric, g.name, g.n + ' 条'].join(' · ');
}
function CompareBox({ rows, g }: { rows: Result[]; g: Group }) {
  const query = new URLSearchParams({ source: g.source });
  rows.forEach((r) => query.append('model', r.model));
  const { data, waiting } = useJSON<Comparison>('/api/compare?' + query);
  const categories: Record<string, string> = {
    coding: '编程',
    creative_writing: '创意写作',
    instruction_following: '指令遵循',
    math: '数学',
    chinese: '中文',
    hard_prompts: '复杂指令',
  };
  const arenaAxes =
    data?.axes.filter((a) => a.name === 'Chatbot Arena' && categories[a.key.split(' / ')[1]]) || [];
  const distinct = [...new Map(data?.axes.map((a) => [a.name, a])).values()];
  const series = arenaAxes.length >= 3 ? arenaAxes : distinct.slice(0, 6);
  const names = series.map((a) =>
    a.name === 'Chatbot Arena'
      ? categories[a.key.split(' / ')[1]] || 'Chatbot Arena'
      : a.name.replace(/^Arena — /, '').replace(/^Agent /, ''),
  );
  const short = names.map((x, i) => (x.length <= 12 ? x : i + 1 + '. ' + x.slice(0, 9) + '…'));
  return (
    <>
      <div className="compare-values">
        {rows.map((r, i) => (
          <div key={r.id}>
            <div className="flex">
              <i style={{ background: colors[i] }} />
              {r.model}
            </div>
            <b>{formatted(r.value, g.unit)}</b>
            <span className="muted">同组第 {r.ranking} 名</span>
          </div>
        ))}
      </div>
      <p className="desc">
        {g.metric} · {g.name}
      </p>
      {!data ? (
        waiting
      ) : series.length ? (
        <>
          <h3>同一来源中的共同评测</h3>
          {series.length >= 3 && (
            <>
              <Graph
                title="共同评测组中的相对排名"
                height={300}
                option={{
                  color: colors,
                  tooltip: tip,
                  radar: {
                    radius: '62%',
                    axisName: textStyle,
                    indicator: short.map((name) => ({ name, max: 100 })),
                  },
                  series: [
                    {
                      type: 'radar',
                      data: rows.map((r, i) => ({
                        name: r.model,
                        value: series.map((a) => +a.percentiles[i].toFixed(1)),
                        areaStyle: { opacity: 0.08 },
                      })),
                    },
                  ],
                }}
              />
              <p className="muted">
                雷达图展示 {series.length} 组的相对排名分位，越靠外名次越高。各项原始分数见下表。
              </p>
            </>
          )}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>评测 / 协议</th>
                  {rows.map((x) => (
                    <th key={x.id}>{x.model}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.axes.map((a, i) => (
                  <tr key={i}>
                    <td className="wrap">
                      {a.name} · {a.metric}
                      <small>{a.key}</small>
                    </td>
                    {a.values.map((v, j) => (
                      <td key={j}>{formatted(v, a.unit)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="desc">未找到每个模型均有唯一记录的共同评测组，仅对比上方选中的运行。</p>
      )}
    </>
  );
}
function ScoreTable({ g, rows }: { g: Group; rows: Result[] }) {
  const { q, set, open, boot } = useApp();
  const [chosen, pick] = useState<Result[]>([]),
    [show, toggle] = useState(false),
    [detail, expand] = useState(0);
  const word = q('q');
  const filtered = rows.filter((x) => findText(word, x.model, x.organization, x.notes));
  const source = boot.sources.find((x) => x.id === g.source)!;
  return (
    <>
      <section className="panel">
        <Heading title={g.comparable ? '同组成绩排名' : '原始成绩明细'}>
          <Input placeholder="搜索模型、机构或配置" value={word} change={(v) => set({ q: v }, true)} />
          {!!g.comparable && (
            <button className="btn primary" disabled={chosen.length < 2} onClick={() => toggle(true)}>
              <Scale size={16} />
              对比 {chosen.length}/4
            </button>
          )}
        </Heading>
        <div className="table-sub flow">
          <span className={'tag ' + (g.comparable ? 'blue' : 'gray')}>{kinds[g.kind] || g.kind}</span>
          <button className="link" onClick={() => open('source', source.id)}>
            {source.name}
          </button>
          <span>{g.models} 个模型标识</span>
          <span className="flex">
            {g.lower ? <ArrowDownNarrowWide size={15} /> : <ArrowUpNarrowWide size={15} />}
            {g.metric} {g.lower ? '越低越好' : '越高越好'}
          </span>
          {chosen.length > 0 && (
            <button className="link" onClick={() => pick([])}>
              清空选择
            </button>
          )}
        </div>
        {!g.comparable && (
          <div className="alert">运行配置不完整或存在差异，按来源记录展示。源站提供名次时保留原名次。</div>
        )}
        <Paged items={filtered} size={15}>
          {(list) => (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    {!!g.comparable && <th>对比</th>}
                    <th>{g.comparable ? '名次' : '源站名次'}</th>
                    <th>模型 / 系统</th>
                    <th>成绩</th>
                    <th>机构</th>
                    <th>记录日期</th>
                    <th>原始证据</th>
                    <th>运行信息</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((r) => {
                    const selected = chosen.some((x) => x.id === r.id);
                    return (
                      <tr key={r.id} className={selected ? 'picked' : ''}>
                        {!!g.comparable && (
                          <td>
                            <Checkbox
                              aria-label={'对比 ' + r.model}
                              checked={selected}
                              disabled={
                                !selected && (chosen.length >= 4 || chosen.some((x) => x.model === r.model))
                              }
                              onChange={() =>
                                pick(selected ? chosen.filter((x) => x.id !== r.id) : [...chosen, r])
                              }
                            />
                          </td>
                        )}
                        <td>
                          <span className={'pos p' + r.ranking}>{r.ranking ?? r.source_rank ?? '—'}</span>
                        </td>
                        <td className="wrap">
                          <b>{r.model}</b>
                          {r.verified != null && (
                            <small>{r.verified ? '平台已验证' : '平台未标为独立验证'}</small>
                          )}
                          {detail === r.id && (
                            <div className="desc">
                              {r.notes || '未提供其他配置'}
                              <br />
                              原始值 {r.value} · {g.unit}
                            </div>
                          )}
                        </td>
                        <td>
                          <b className="score-val">{formatted(r.value, g.unit)}</b>
                        </td>
                        <td className="wrap">{r.organization || '—'}</td>
                        <td>{r.reported?.slice(0, 10) || '—'}</td>
                        <td>
                          <Out url={r.url}>查看来源</Out>
                        </td>
                        <td>
                          <button
                            className="link flex"
                            aria-expanded={detail === r.id}
                            onClick={() => expand(detail === r.id ? 0 : r.id)}
                          >
                            {detail === r.id ? '收起' : '详情'}
                            {detail === r.id ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Paged>
      </section>
      <Modal
        title="模型成绩对比"
        open={show}
        onCancel={() => toggle(false)}
        width={790}
        footer={null}
        destroyOnHidden
      >
        {show && <CompareBox g={g} rows={chosen} />}
      </Modal>
    </>
  );
}

function AllScores({ data }: { data: Scores }) {
  const { q, set, boot, open } = useApp();
  const groups = new Map(data.groups.map((g) => [g.id, g]));
  const word = q('q');
  const list = data.rows.filter((r) =>
    findText(word, r.model, r.organization, r.notes, groups.get(r.groupId!)?.name || ''),
  );
  return (
    <section className="panel scores-raw">
      <Heading title="跨协议原始记录">
        <Input value={word} change={(v) => set({ q: v }, true)} placeholder="搜索模型、机构或配置" />
      </Heading>
      <div className="table-sub">
        共 {fmt(data.groups.length)} 种运行协议与指标组合，保留原始单位，分组后可查看名次。
      </div>
      <Paged items={list} size={15}>
        {(rows) => (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>模型 / 系统</th>
                  <th>成绩</th>
                  <th>指标与运行协议</th>
                  <th>来源</th>
                  <th>记录日期</th>
                  <th>查看</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const g = groups.get(r.groupId!)!;
                  const s = boot.sources.find((x) => x.id === g.source)!;
                  return (
                    <tr key={r.id}>
                      <td className="wrap">
                        <b>{r.model}</b>
                        <small>{r.organization}</small>
                      </td>
                      <td>{formatted(r.value, g.unit)}</td>
                      <td className="wrap">
                        {g.metric}
                        <small>{g.name}</small>
                      </td>
                      <td className="wrap">
                        <button className="link" onClick={() => open('source', s.id)}>
                          {s.name}
                        </button>
                        <small>
                          <Out url={r.url}>原始证据</Out>
                        </small>
                      </td>
                      <td>{r.reported?.slice(0, 10) || '—'}</td>
                      <td>
                        <button
                          className="link"
                          onClick={() => set({ raw: '', protocol: r.groupId!, q: '' })}
                        >
                          查看分组
                        </button>
                      </td>
                    </tr>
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

export function ScoresPage() {
  const { q, set, boot, open, byId } = useApp();
  const source = q('source');
  const choices = useMemo(
    () =>
      boot.benchmarks
        .filter((b) => b.count && (!source || b.scored.includes(source)))
        .sort((a, b) => b.count - a.count),
    [boot, source],
  );
  const id = q('benchmark', choices.find((b) => b.id === 'chatbot_arena')?.id || choices[0]?.id || '');
  const current = byId.get(id);
  const raw = q('raw') === '1';
  const query = new URLSearchParams({ benchmark: id, source, protocol: q('protocol'), raw: raw ? '1' : '' });
  const { data, waiting } = useJSON<Scores>(id ? '/api/scores?' + query : '');
  const sources = boot.sources.filter((s) => s.scores > 0);
  const group = data?.group;
  let trendHref = '/trends';
  if (group && !raw) {
    if (group.benchmark === 'chatbot_arena' && group.name.includes(' / overall / '))
      trendHref += '?basis=arena';
    else if (
      group.comparable &&
      data.rows.some((row) => row.reported) &&
      !['arena', 'arena_history'].includes(group.source)
    ) {
      trendHref +=
        '?' +
        new URLSearchParams({
          basis: group.source === 'epoch' ? 'release' : 'record',
          benchmark: id,
          protocol: group.id,
        });
    }
  }
  return (
    <>
      <Title name="模型排行" description={fmt(boot.scores) + ' 条成绩 · 仅在相同来源、版本与评测协议内排名'}>
        <a className="btn" href={trendHref}>
          <ChartSpline size={16} />
          {trendHref === '/trends' ? '浏览模型趋势' : '查看趋势'}
        </a>
        <Seg
          value={raw ? '1' : ''}
          items={[
            ['', '同组排行'],
            ['1', '全部记录'],
          ]}
          change={(v) => set({ raw: v, q: '' })}
        />
      </Title>
      <section className="panel score-filters">
        <div className={raw ? 'score-choices raw' : 'score-choices'}>
          <label>
            数据来源
            <Filter
              label="数据来源"
              search
              value={source}
              width="100%"
              options={[['', '全部来源'], ...sources.map((s): [string, string] => [s.id, s.name])]}
              change={(v) =>
                set({
                  source: v,
                  protocol: '',
                  q: '',
                  benchmark: current && (!v || current.scored.includes(v)) ? id : '',
                })
              }
            />
          </label>
          <label>
            评测项目
            <Filter
              label="评测项目"
              search
              value={id}
              width="100%"
              options={choices.map((b) => [b.id, b.name])}
              change={(v) => set({ benchmark: v, q: '', protocol: '' })}
            />
          </label>
          {!raw && (
            <label>
              指标与运行协议
              {group && data ? (
                <Filter
                  label="指标与运行协议"
                  value={group.id}
                  search
                  width="100%"
                  options={data.groups.map((x) => [
                    x.id,
                    (source ? '' : (sources.find((s) => s.id === x.source)?.name || '') + ' · ') +
                      scoreGroup(x),
                  ])}
                  change={(v) => set({ protocol: v, q: '' })}
                />
              ) : (
                <span className="muted">—</span>
              )}
            </label>
          )}
        </div>
        {current && (
          <div className="score-context">
            <Tag domain={current.domain} />
            <button className="bench-link" onClick={() => open('benchmark', id)}>
              {current.name}
            </button>
            {!raw && group && <span>{group.name}</span>}
          </div>
        )}
      </section>
      {raw && data && group ? (
        <AllScores data={data} />
      ) : group ? (
        <ScoreTable g={group} rows={data.rows} key={group.id} />
      ) : !id || data ? (
        <section className="panel">
          <EmptyState text="这个评测没有可用的成绩记录" />
          <div className="center">
            <button className="btn" onClick={() => set({ benchmark: '', protocol: '', source: '' })}>
              返回默认榜单
            </button>
            {current && (
              <button className="btn" onClick={() => open('benchmark', id)}>
                查看采用详情
              </button>
            )}
          </div>
        </section>
      ) : (
        waiting
      )}
    </>
  );
}
