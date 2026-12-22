import type { Metadata } from 'next';
import { AntdRegistry } from '@ant-design/nextjs-registry';
import '@fontsource-variable/inter/index.css';
import './globals.css';
export const metadata: Metadata = {
  title: 'Benchmark Vision · AI 评测数据平台',
  description: '追踪 AI 实验室发布报告中的评测采用率，查询有来源的模型成绩。',
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <AntdRegistry>{children}</AntdRegistry>
      </body>
    </html>
  );
}
