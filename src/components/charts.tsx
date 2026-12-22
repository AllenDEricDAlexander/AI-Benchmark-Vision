import dynamic from 'next/dynamic';
import { colors } from '@/lib/constants';
import type { Stat, periods } from '@/lib/stats';
import { useApp } from './common';
export const Graph = dynamic(() => import('./plot'), {
  ssr: false,
  loading: () => <div className="chart-load" />,
});
export const textStyle = {
  fontFamily: 'Inter Variable, PingFang SC, sans-serif',
  fontSize: 11,
  color: '#738097',
};
export const tip = {
  renderMode: 'richText',
  backgroundColor: '#17233b',
  textStyle: { fontSize: 12, color: '#fff' },
  borderWidth: 0,
  padding: 12,
  confine: true,
};
export function Trend({
  lines,
  slots,
  rank = false,
  height = 265,
}: {
  lines: Stat[];
  slots: ReturnType<typeof periods>;
  rank?: boolean;
  height?: number;
}) {
  const { open } = useApp();
  const max = rank ? Math.max(1, ...lines.flatMap((l) => l.ranks.map((x) => x ?? 0))) : 100;
  return (
    <Graph
      title={rank ? '按报告采用次数排名' : '按报告统计采用率'}
      height={height}
      onPoint={(name) => {
        const target = lines.find((l) => l.b.name === name);
        if (target) open('benchmark', target.b.id);
      }}
      option={{
        animationDuration: 380,
        grid: { left: 4, right: 23, top: 18, bottom: 9, containLabel: true },
        tooltip: {
          ...tip,
          trigger: 'axis',
          axisPointer: { type: 'line', lineStyle: { type: 'dashed', color: '#acb6cb' } },
          order: rank ? 'valueAsc' : 'valueDesc',
          valueFormatter: (n: number | null) => (n == null ? '—' : rank ? '#' + n : n.toFixed(1) + '%'),
        },
        xAxis: {
          data: slots.map((s) => s.label),
          type: 'category',
          boundaryGap: false,
          axisTick: { show: false },
          axisLine: { show: false },
          axisLabel: {
            ...textStyle,
            hideOverlap: true,
            margin: 15,
            showMinLabel: true,
            showMaxLabel: true,
            formatter: (s: string) => (slots.length > 7 ? s.slice(2) : s),
          },
        },
        yAxis: {
          type: 'value',
          inverse: rank,
          min: rank ? 1 : 0,
          max: rank ? Math.max(5, Math.ceil(max / 5) * 5) : 100,
          splitNumber: 5,
          axisLabel: { ...textStyle, margin: 13, formatter: rank ? '#{value}' : '{value}%' },
          splitLine: { lineStyle: { type: 'dashed', color: '#e6eaf1' } },
        },
        series: lines.map((line, i) => ({
          name: line.b.name,
          type: 'line',
          data: rank ? line.ranks : line.series.map((x) => (x == null ? null : +x.toFixed(2))),
          color: colors[i % colors.length],
          smooth: rank ? 0 : 0.22,
          smoothMonotone: 'x',
          symbol: 'emptyCircle',
          symbolSize: 6.5,
          showAllSymbol: true,
          connectNulls: false,
          lineStyle: { width: 2.5, color: colors[i % colors.length] },
          itemStyle: { color: colors[i % colors.length], borderWidth: 2 },
          emphasis: { focus: 'series', scale: 1.6 },
        })),
      }}
    />
  );
}
export function Spark({ points }: { points: (number | null)[] }) {
  const x = (i: number) => (points.length <= 1 ? 50 : (i * 96) / (points.length - 1) + 2);
  return (
    <svg viewBox="0 0 100 28" width="100" height="28" aria-label="区间采用率走势">
      <path
        d={points
          .map((v, i) =>
            v == null ? '' : (points[i - 1] == null ? 'M' : 'L') + x(i) + ' ' + (25 - v * 0.22),
          )
          .join(' ')}
        stroke="#4077ed"
        fill="none"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {points.map((v, i) =>
        v != null && ((points[i - 1] == null && points[i + 1] == null) || i === points.length - 1) ? (
          <circle key={i} cx={x(i)} cy={25 - v * 0.22} r={2.2} fill="#4077ed" />
        ) : null,
      )}
    </svg>
  );
}
