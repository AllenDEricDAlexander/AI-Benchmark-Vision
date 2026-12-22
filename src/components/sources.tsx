import { useState } from 'react';
import { Download, BookOpen, ChevronRight, Database, FileJson, FileSpreadsheet } from 'lucide-react';
import { Title, Heading, Out, Input, Seg, EmptyState, useApp, useJSON } from './common';
import { findText } from '@/lib/stats';
import { fmt } from '@/lib/constants';
import type { SourceInfo, Details } from '@/lib/types';

const size = (v: number) => (v >= 1048576 ? (v / 1048576).toFixed(1) + ' MB' : Math.ceil(v / 1024) + ' KB');
const download = (file: string) => '/api/download?file=' + file;
const policy: Record<string, string> = { open: '允许导出', local: '本地研究', link: '仅链接' };
const states: Record<string, string> = {
  ok: '已采集',
  link: '未抓取',
  failed: '采集失败',
  stale: '沿用上版',
};
function License({ s }: { s: SourceInfo }) {
  return (
    <span className={'tag ' + (s.policy === 'open' ? 'jade' : s.policy === 'local' ? 'blue' : 'gray')}>
      {s.policy === 'open' && s.exported < s.scores ? '部分开放' : policy[s.policy]}
    </span>
  );
}
export function SourceDetail({ id }: { id: string }) {
  const { boot } = useApp();
  const s = boot.sources.find((x) => x.id === id)!;
  const { data, waiting } = useJSON<Details>('/api/detail?type=source&id=' + encodeURIComponent(id));
  return (
    <div className="inspect">
      <License s={s} />
      <h2>{s.name}</h2>
      <p>{s.author}</p>
      <div className="actions">
        <Out url={s.url}>发布页面</Out>
        <Out url={s.terms}>许可依据</Out>
      </div>
      <div className="desc">{s.description}</div>
      <div className="summary-line">
        <span>
          评测项<b>{fmt(s.benchmarks)}</b>
        </span>
        <span>
          成绩记录<b>{fmt(s.scores)}</b>
        </span>
        <span>
          允许导出<b>{fmt(s.exported)}</b>
        </span>
      </div>
      <p>
        采集状态　{states[s.state]}　{s.at?.slice(0, 19).replace('T', ' ')} {s.at && 'UTC'}
      </p>
      {s.version && <p className="wrap">版本　{s.version}</p>}
      <p>条款　{s.license}</p>
      {!!s.warnings.length && (
        <details open={s.warnings.length < 6}>
          <summary>范围与异常说明 · {s.warnings.length}</summary>
          {s.warnings.map((w, i) => (
            <p className="desc" key={i}>
              {w}
            </p>
          ))}
        </details>
      )}
      {!!s.scores && (
        <a className="btn" href={'/scores?source=' + encodeURIComponent(id)}>
          查看该来源成绩 <ChevronRight size={14} />
        </a>
      )}
      {!data ? (
        waiting
      ) : (
        <>
          {data.notice && (
            <details>
              <summary>完整署名与授权文本</summary>
              <pre>{data.notice}</pre>
            </details>
          )}
          {!!data.files?.length && (
            <details>
              <summary>采集文件与 SHA-256 · {data.files.length}</summary>
              {data.files.map((f, i) => (
                <p key={i} className="desc">
                  <Out url={f.url}>
                    {new URL(f.url).hostname} · {size(f.bytes)}
                  </Out>
                  <br />
                  {f.sha256}
                </p>
              ))}
            </details>
          )}
        </>
      )}
    </div>
  );
}
export function Sources() {
  const { boot, open } = useApp();
  const [mode, filter] = useState(''),
    [q, search] = useState('');
  const selected = boot.sources.filter(
    (s) => (!mode || mode === s.policy) && findText(q, s.name, s.author, s.description, s.id),
  );
  const formats = [
    ['open.sqlite', 'SQLite', Database],
    ['scores.csv', 'CSV', FileSpreadsheet],
    ['scores.jsonl', 'JSONL', FileJson],
  ] as const;
  return (
    <>
      <Title
        name="数据源与署名"
        description={
          boot.sources.filter((s) => s.at).length +
          ' 个采集来源 · 快照生成于 ' +
          boot.created.slice(0, 19).replace('T', ' ') +
          ' UTC'
        }
      >
        <a className="btn" href={download('NOTICE.txt')}>
          <BookOpen size={16} />
          署名与许可
        </a>
        <a className="btn" href={download('SOURCES.json')}>
          <Download size={16} />
          下载清单
        </a>
        <a className="btn primary" href={download('benchmark-vision-open.zip')}>
          <Download size={16} />
          下载完整开放包
        </a>
      </Title>
      <section className="panel downloads" id="downloads">
        <Heading title="开放数据下载">
          <span className="muted">含 {fmt(boot.exported)} 条可再分发成绩</span>
        </Heading>
        <div className="files">
          {formats.map(([file, label, Icon]) => (
            <a key={file} href={download(file)}>
              <div className="symbol blue">
                <Icon size={20} />
              </div>
              <div>
                <b>{label}</b>
                <small>
                  {file} · {size(boot.downloads.find((f) => f.name === file)?.bytes || 0)}
                </small>
              </div>
              <Download size={17} />
            </a>
          ))}
        </div>
        <p className="muted">
          请保留原作者署名与来源链接。各来源独立授权，下载清单中附文件校验值。本地研究数据不进入下载包。
        </p>
      </section>
      <section className="panel">
        <Heading title="来源清单">
          <Input placeholder="搜索来源或作者" value={q} change={search} />
          <Seg
            items={[
              ['', '全部'],
              ['open', '可导出'],
              ['local', '本地研究'],
              ['link', '仅链接'],
            ]}
            value={mode}
            change={filter}
          />
        </Heading>
        {selected.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>来源与作者</th>
                  <th>状态</th>
                  <th>评测项</th>
                  <th>成绩数</th>
                  <th>允许导出</th>
                  <th>数据范围</th>
                  <th>采集时间</th>
                  <th>详情</th>
                </tr>
              </thead>
              <tbody>
                {selected.map((s) => (
                  <tr key={s.id}>
                    <td className="wrap">
                      <button className="bench-link" onClick={() => open('source', s.id)}>
                        {s.name}
                      </button>
                      <small>{s.author}</small>
                      <Out url={s.url}>来源链接</Out>
                    </td>
                    <td>
                      <span className={'status ' + s.state}>{states[s.state]}</span>
                    </td>
                    <td>{fmt(s.benchmarks)}</td>
                    <td>
                      {s.scores ? (
                        <a className="link" href={'/scores?source=' + s.id}>
                          {fmt(s.scores)}
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{s.exported ? fmt(s.exported) : '—'}</td>
                    <td>
                      <License s={s} />
                    </td>
                    <td>{s.at?.slice(0, 10) || '—'}</td>
                    <td>
                      <button className="link flex" onClick={() => open('source', s.id)}>
                        查看 <ChevronRight size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState />
        )}
      </section>
      <section className="panel citation">
        <h2>引用说明</h2>
        {boot.scope === 'local' && (
          <p>
            历史报告样本来自 <Out url="https://arxiv.org/abs/2609.11115">Wu 等 · Benchmark Radar</Out> 的{' '}
            <Out url="https://github.com/ktwu01/benchmark-radar/releases/tag/v0.18.0">v0.18.0</Out>，其中包含{' '}
            <Out url="https://x.com/_jasonwei/status/2120283338640621826">Jason Wei 的发布矩阵</Out>
            。文档日期以原始报告为准。自动抽取的新模型卡另列为候选。
          </p>
        )}
        <p>
          网站代码采用 GPL
          v3。公开成绩的许可及署名随数据保留，详情见各来源说明。各来源可能收录相同的观测，总数按记录计算。跨来源的模型标识并未全部消歧。
        </p>
      </section>
    </>
  );
}
