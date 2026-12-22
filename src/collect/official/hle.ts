import { load } from 'cheerio';
import type { Source, Bench, Score, Batch } from '../contract';
import { getText } from '../http';
import { finish, metric, req } from './helpers';

const benchmark: Bench = {
  id: 'hle',
  name: "Humanity's Last Exam",
  domain: 'reasoning',
  url: 'https://www.lastexam.ai/',
};

export function parseHle(html: string): Batch {
  const $ = load(html);
  const table = $('table').filter((_, el) => {
    const text = $(el).find('thead').text().replace(/\s+/g, ' ');
    return text.includes('CalibrationError') && text.includes('Accuracy') && text.includes('Model');
  });
  if (table.length !== 1) throw new Error('Could not find the HLE quantitative results table');
  const context = table.closest('section').text().replace(/\s+/g, ' ');
  const judge = req(context.match(/Judge Model:\s*([^|]+)\|/)?.[1], 'HLE judge');
  const update = req(
    context.match(/Dataset Updated:\s*([A-Za-z]+ \d+(?:st|nd|rd|th)?, \d{4})/)?.[1],
    'HLE dataset updated date',
  );
  const version = `Dataset updated ${update}`;
  const scores: Score[] = [];
  for (const row of table.find('tbody tr').toArray()) {
    const cols = $(row)
      .find('td')
      .map((_, cell) => $(cell).text().trim())
      .get();
    if (cols.length !== 3) throw new Error('HLE result row shape changed');
    const textOnly = cols[0].endsWith('*');
    const model = cols[0].replace(/\*$/, '').trim();
    const protocol = `HLE · ${version} · Judge ${judge} · ${textOnly ? 'Text-only subset' : 'Full dataset'} · Tool setting unspecified by this table`;
    const common = {
      benchmark: benchmark.id,
      model,
      version,
      unit: '%',
      url: benchmark.url!,
      protocol,
      comparable: false,
      kind: 'official' as const,
    };
    scores.push(
      { ...common, metric: 'Accuracy', value: metric(cols[1], 'HLE accuracy') },
      {
        ...common,
        metric: 'Calibration error',
        value: metric(cols[2], 'HLE calibration error'),
        lower: true,
      },
    );
  }
  return finish([benchmark], scores);
}

export const hle: Source = {
  id: 'hle_official',
  name: "Humanity's Last Exam",
  url: benchmark.url!,
  author: 'Center for AI Safety & Scale AI, Humanity’s Last Exam authors',
  license: 'Public quantitative results; redistribution terms unconfirmed',
  terms: 'https://huggingface.co/datasets/cais/hle',
  policy: 'local',
  description:
    '官网公开的准确率和校准误差，区分文本子集和完整集，保留 judge 与数据集更新版本；不获取评测题目。',
  collect: async () => parseHle(await getText(benchmark.url!, { maxBytes: 8 * 1024 * 1024 })),
};
