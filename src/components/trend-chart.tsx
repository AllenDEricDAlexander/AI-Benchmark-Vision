import { Graph, textStyle, tip } from './charts';
import { colors } from '@/lib/constants';
import { calendarPeriods, type Grain, type Instrument, type TrendPoint, type ModelPoint } from '@/lib/trends';

export const isPct = (unit: string) => ['%', 'percent', 'percentage', 'proportion'].includes(unit);
export const scale = (value: number, unit: string) => (unit === 'proportion' ? value * 100 : value);
export function numberLabel(value: number, unit: string) {
  return (
    scale(value, unit).toLocaleString('en-US', { maximumFractionDigits: isPct(unit) ? 1 : 2 }) +
    (isPct(unit) ? '%' : '')
  );
}
export type Line = { key: string; points: TrendPoint[] };
export function compact(label: string) {
  return label
    .replace(/-20\d\d-\d\d-\d\d$/, '')
    .replace(/-20\d{6}$/, '')
    .replace(/-(mini|nano|pro|turbo|astra|sol|luna|terra)\b/gi, ' $1');
}

// Label a few, widely spaced winners. Give short generation names priority
// over configuration-heavy checkpoint names, never label an average as a model.
function captions(points: TrendPoint[], active: TrendPoint) {
  const names = new Map<string, string>();
  const stamp = (p: TrendPoint) => Date.parse(p.period);
  const span = stamp(points.at(-1)!) - stamp(points[0]);
  const placed = [stamp(active)];
  const labels = points
    .map((point, i) => {
      const name = compact(point.models[0].run.label).replace(/^(GPT-\d+(?:\.\d+)?)-\d{4}$/, '$1');
      const peak =
        point.value > (points[i - 1]?.value ?? -Infinity) &&
        point.value >= (points[i + 1]?.value ?? -Infinity);
      const priority =
        i === 0 ? 0 : /^GPT-\d+o?$/.test(name) ? 1 : peak ? 2 : point.models.length > 1 ? 3 : 4;
      return { point, name, priority };
    })
    .sort((a, b) => a.priority - b.priority);
  for (const { point, name } of labels) {
    if (point === active || name.length > 25 || [...names.values()].includes(name)) continue;
    if (placed.some((t) => Math.abs(t - stamp(point)) < span * 0.145)) continue;
    names.set(point.period, name);
    placed.push(stamp(point));
  }
  return names;
}
type Datum = {
  value: [number | string, number | null];
  point?: TrendPoint;
  model?: ModelPoint;
  label?: unknown;
};

export function ModelChart({
  lines,
  unit,
  grain,
  active,
  onSelect,
  showModels,
  mean,
}: {
  lines: Line[];
  unit: Instrument['unit'];
  grain: Grain;
  active: TrendPoint;
  onSelect: (point: TrendPoint) => void;
  showModels: boolean;
  mean: boolean;
}) {
  const periods = [...new Set(lines.flatMap((l) => l.points.map((p) => p.period)))].sort();
  const calendar =
    grain === 'day' ? periods : calendarPeriods(periods[0], periods[periods.length - 1], grain);
  const time = grain === 'day' && periods.length > 1;
  const shortRange = time && Date.parse(periods.at(-1)!) - Date.parse(periods[0]) < 365 * 86400000;
  const marks =
    lines.length === 1 && time && !mean ? captions(lines[0].points, active) : new Map<string, string>();
  const x = (period: string) => (time ? Date.parse(period) : period);
  const allScores: number[] = [];
  const lookup = new Map<string, Datum[]>();
  const series = lines.flatMap((line, index) => {
    const color = colors[index];
    const byPeriod = new Map(line.points.map((p) => [p.period, p]));
    const dots: Datum[] = [];
    const lineData: Datum[] = (time ? line.points.map((p) => p.period) : calendar).map((period) => {
      const point = byPeriod.get(period);
      if (!point) return { value: [x(period), null] };
      const y = scale(point.value, unit);
      allScores.push(y);
      if (showModels)
        for (const model of point.models) {
          if (model.run.value === point.value) continue;
          const n = scale(model.run.value, unit);
          dots.push({ value: [x(period), n], point, model });
          allScores.push(n);
        }
      const selected = point.period === active.period && line.key === active.key;
      const caption = marks.get(period);
      const label =
        selected || caption
          ? {
              show: true,
              position: 'top',
              distance: selected ? 11 : 8,
              color: selected ? color : '#48618c',
              fontFamily: textStyle.fontFamily,
              fontSize: selected ? 12 : 11,
              fontWeight: 600,
              backgroundColor: '#fff',
              borderColor: color + '45',
              borderWidth: selected ? 1 : 0,
              borderRadius: 5,
              padding: selected ? [4, 7] : [2, 3],
              formatter: () => (selected ? numberLabel(point.value, unit) : caption),
            }
          : { show: false };
      return {
        value: [x(period), y],
        point,
        label,
        symbolSize: selected ? 12 : point.models.length > 1 ? 9 : 7,
        itemStyle: { color: selected ? color : '#fff', borderWidth: 2, borderColor: color },
      };
    });
    const dotName = 'models:' + index;
    lookup.set(line.key, lineData);
    lookup.set(dotName, dots);
    return [
      {
        name: dotName,
        type: 'scatter',
        data: dots,
        symbolSize: 7,
        z: 2,
        itemStyle: { color, opacity: 0.42 },
      },
      {
        name: line.key,
        type: 'line',
        data: lineData,
        symbol: 'circle',
        showAllSymbol: true,
        connectNulls: false,
        z: 4,
        lineStyle: { color, width: 2.6 },
        color,
        emphasis: { scale: 1.4 },
        labelLayout: { hideOverlap: true },
        areaStyle:
          lines.length === 1
            ? {
                color: {
                  type: 'linear',
                  x: 0,
                  y: 0,
                  x2: 0,
                  y2: 1,
                  colorStops: [
                    { offset: 0, color: color + '27' },
                    { offset: 1, color: color + '02' },
                  ],
                },
              }
            : undefined,
      },
    ];
  });
  const minimum = Math.min(...allScores),
    maximum = Math.max(...allScores);
  const unscaled = maximum - minimum || Math.abs(maximum) * 0.2 || 1;
  const base = 10 ** Math.floor(Math.log10(unscaled / 5));
  const step = ([1, 2, 2.5, 5, 10].find((x) => x * base >= unscaled / 6) ?? 10) * base;
  const min = Math.floor((minimum - step * 0.35) / step) * step,
    max = Math.ceil((maximum + step * 0.35) / step) * step;
  const axisText = (s: string) => s.replace(/[{}]/g, '').slice(0, 58);
  const formatTip = (params: { data: Datum }) => {
    const { point, model } = params.data;
    if (!point) return '';
    const displayed = model ? [model] : point.models.slice(0, 5);
    return [
      point.period + '  ·  ' + axisText(point.key),
      (mean ? '型号均值 ' : '当期最佳 ') +
        numberLabel(point.value, unit) +
        '  ·  ' +
        point.models.length +
        ' 个型号',
      ...displayed.map((m) => axisText(compact(m.run.label)) + '   ' + numberLabel(m.run.value, unit)),
      ...(!model && point.models.length > 5 ? ['另有 ' + (point.models.length - 5) + ' 个型号'] : []),
    ].join('\n');
  };
  return (
    <Graph
      title={lines.map((l) => l.key).join('、') + ' · ' + (mean ? '型号均值' : '当期最佳') + '变化'}
      height={325}
      onPoint={(name, index) => {
        const p = lookup.get(name)?.[index]?.point;
        if (p) onSelect(p);
      }}
      option={{
        useUTC: true,
        animation: false,
        grid: { left: 8, right: 32, top: 43, bottom: 14, containLabel: true },
        tooltip: {
          ...tip,
          trigger: 'item',
          formatter: formatTip,
          textStyle: { ...tip.textStyle, lineHeight: 22 },
          hideDelay: 80,
        },
        xAxis: {
          type: time ? 'time' : 'category',
          data: time ? undefined : calendar,
          boundaryGap: time ? ['3%', '3%'] : true,
          splitNumber: 6,
          minInterval: time ? 86400000 : undefined,
          axisTick: { show: false },
          axisLine: { lineStyle: { color: '#e6ebf5' } },
          axisLabel: {
            ...textStyle,
            hideOverlap: true,
            margin: 14,
            formatter: (v: number | string) => {
              if (!time) return String(v);
              const date = new Date(Number(v)).toISOString().slice(0, 10);
              return date < periods[0] || date > periods.at(-1)! ? '' : date.slice(0, shortRange ? 10 : 7);
            },
          },
        },
        yAxis: {
          type: 'value',
          min: isPct(unit) && minimum >= 0 ? Math.max(0, min) : min,
          max: isPct(unit) && maximum <= 100 ? Math.min(100, max) : max,
          axisLabel: {
            ...textStyle,
            margin: 11,
            formatter: (n: number) =>
              n.toLocaleString('en-US', { maximumFractionDigits: 4 }) + (isPct(unit) ? '%' : ''),
          },
          splitLine: { lineStyle: { type: 'dashed', color: '#e5eaf3' } },
        },
        series,
      }}
    />
  );
}
