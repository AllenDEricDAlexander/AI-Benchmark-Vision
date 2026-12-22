import { useState } from 'react';
import { useApp, Heading, Seg, EmptyState } from './common';
import { Graph, textStyle, tip } from './charts';
import { colors } from '@/lib/constants';
import { type statistics } from '@/lib/stats';

export function Breakdown({ stats }: { stats: ReturnType<typeof statistics> }) {
  const { boot, byId, open } = useApp();
  const [order, change] = useState('high');
  const tasks = order === 'high' ? boot.saturation.slice(0, 8) : boot.saturation.slice(-8).reverse();
  const domains = ['Agent 与工具', '编程与软件工程', '数学与推理', '多模态', '知识与科学', '其他领域'];
  const series = stats.slots.map((slot) => {
    const bins = domains.map(() => 0);
    for (const [id, n] of Object.entries(slot.map)) {
      const index = domains.indexOf(byId.get(id)?.category || '');
      bins[index === -1 ? 5 : index] += n;
    }
    const total = bins.reduce((x, y) => x + y, 0);
    return bins.map((n) => (total ? +((n / total) * 100).toFixed(1) : null));
  });
  return (
    <div className="overview-grid more-analysis">
      <section className="panel trend">
        <Heading
          title="评测领域演变"
          hint="每份报告对同一评测计一次。占比为该领域采用次数除以同期所有评测的采用次数。"
        />
        <div className="legend">
          {domains.map((d, i) => (
            <span key={d}>
              <i style={{ background: colors[i] }} />
              {d}
            </span>
          ))}
        </div>
        {stats.now.length ? (
          <Graph
            title="各领域采用次数占比"
            height={268}
            option={{
              tooltip: {
                ...tip,
                trigger: 'axis',
                valueFormatter: (v: number) => (v == null ? '—' : v + '%'),
              },
              grid: { left: 5, right: 8, top: 12, bottom: 6, containLabel: true },
              animationDuration: 300,
              xAxis: {
                type: 'category',
                axisTick: { show: false },
                axisLine: { show: false },
                data: stats.slots.map((x) => x.label),
                axisLabel: { ...textStyle, hideOverlap: true },
              },
              yAxis: {
                type: 'value',
                max: 100,
                axisLabel: { ...textStyle, formatter: '{value}%' },
                splitLine: { lineStyle: { color: '#e6eaf1', type: 'dashed' } },
              },
              series: domains.map((name, i) => ({
                type: 'bar',
                name,
                color: colors[i],
                stack: 'share',
                barMaxWidth: 52,
                data: series.map((s) => s[i]),
              })),
            }}
          />
        ) : (
          <EmptyState />
        )}
        <div className="chart-note">以同期全部评测采用次数为分母，按领域计算占比</div>
      </section>
      <section className="panel toplist">
        <Heading
          title="评测饱和度"
          hint="使用 Benchmark Saturation 研究公布的指数，越接近 1 代表头部模型分数越趋于饱和。此处使用独立研究样本。"
        >
          <Seg
            value={order}
            items={[
              ['high', '最高'],
              ['low', '最低'],
            ]}
            change={change}
          />
        </Heading>
        {tasks.length ? (
          <div className="bars">
            {tasks.map((t, i) => (
              <button
                key={t.version}
                className="bar-row"
                title={t.version}
                onClick={() => open('benchmark', t.benchmark)}
              >
                <span className="pos">{i + 1}</span>
                <span className="bar-name">{byId.get(t.benchmark)?.name || t.version}</span>
                <span className="rail">
                  <i style={{ width: t.value * 100 + '%', background: '#0ca48c' }} />
                </span>
                <span className="bar-val">{t.value.toFixed(3)}</span>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState />
        )}
        <div className="chart-note">
          <span>独立研究样本 · {boot.saturation.length} 项</span>
          {!!tasks.length && (
            <button className="link" onClick={() => open('source', 'benchmark_saturation')}>
              Benchmark Saturation ↗
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
