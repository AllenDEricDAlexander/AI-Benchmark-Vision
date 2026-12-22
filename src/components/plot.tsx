'use client';
import { useEffect, useRef } from 'react';
import { init, use, type EChartsCoreOption } from 'echarts/core';
import { LineChart, RadarChart, HeatmapChart, BarChart } from 'echarts/charts';
import {
  TooltipComponent,
  GridComponent,
  LegendComponent,
  VisualMapComponent,
  RadarComponent,
} from 'echarts/components';
import { SVGRenderer } from 'echarts/renderers';

use([
  LineChart,
  BarChart,
  RadarChart,
  HeatmapChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  VisualMapComponent,
  RadarComponent,
  SVGRenderer,
]);

export default function Plot({
  option,
  title,
  height = 294,
  onPoint,
}: {
  option: EChartsCoreOption;
  title: string;
  height?: number;
  onPoint?: (value: string, index: number) => void;
}) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const host = el.current!;
    const graph = init(host, null, { renderer: 'svg' });
    graph.setOption(option);
    if (onPoint) graph.on('click', (e) => onPoint(e.seriesName || e.name, e.dataIndex));
    const observer = new ResizeObserver(() => graph.resize());
    observer.observe(host);
    return () => {
      observer.disconnect();
      graph.dispose();
    };
  }, [option, onPoint]);
  return <div role="img" ref={el} aria-label={title} style={{ height, width: '100%', minWidth: 0 }} />;
}
