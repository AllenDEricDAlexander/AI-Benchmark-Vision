import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCeval, parseCmmlu, parseSuperclue, parseSuperclueAgent, sources } from '../src/collect/chinese';
import { validatePack, sha } from '../src/collect/database';

const cevalMarkdown = `
## Leaderboard
#### Zero-shot
| Model | STEM | Average |
| --- | --- | --- |
| GPT-4 | 65.2 | 66.4 |
#### Five-shot
| Model | STEM | Average |
| --- | --- | --- |
| GPT-4 | 67.1 | 68.7 |
## C-Eval Hard Leaderboard
| Model | Zero-shot | Five-shot |
| --- | --- | --- |
| GPT-4 | 53.3 | 54.9 |
## Results On Validation Split
| Model | Zero-shot | Five-shot |
| --- | --- | --- |
| GPT-4 | 66.7 | 69.9 |
## Data
| Model | Average |
| --- | --- |
| Training data | 5 |
`;

test('C-Eval distinguishes test, Hard and validation splits and shot count, excluding non-leaderboard sections', () => {
  const batch = parseCeval(cevalMarkdown);
  assert.equal(batch.benchmarks[0].id, 'c_eval');
  assert.deepEqual(
    batch.scores.map((s) => s.value),
    [65.2, 66.4, 67.1, 68.7, 53.3, 54.9, 66.7, 69.9],
  );
  assert.equal(new Set(batch.scores.map((s) => s.protocol)).size, 6);
  assert.equal(batch.scores.filter((s) => s.metric === 'accuracy').length, 6);
  assert.ok(batch.scores.every((s) => s.noExport && s.unit === 'percent'));
  assert.throws(
    () => parseCeval(cevalMarkdown.replace('## Results On Validation Split', '## Unexpected heading')),
    /Incomplete C-Eval/,
  );
});

const cmmluMarkdown = `
## Leaderboard
<details>
<summary>Five-shot</summary>
| Model | STEM | Humanities | Average |
| --- | --- | --- | --- |
| Open Access Models |
| [Example](https://example.org/model) | **71.9** | 79.2 | 75.0 |
| Models with Limited Access |
| ClosedModel | 50 | 52 | 51 |
| Random | 25 | 25 | 25 |
</details>
<details>
<summary>Zero-shot</summary>
| Model | STEM | Humanities | Average |
| --- | --- | --- | --- |
| Open Access Models |
| [Example](https://example.org/model) | 90 | 80 | 85 |
</details>
## How to submit
`;

test('CMMLU preserves public/limited access notes, excludes random baseline and separates both prompting settings', () => {
  const batch = parseCmmlu(cmmluMarkdown);
  assert.equal(batch.scores.length, 9);
  assert.equal(batch.scores[0].model, 'Example');
  assert.equal(batch.scores[0].value, 71.9);
  assert.match(batch.scores[3].notes!, /Limited Access/);
  assert.match(batch.scores.at(-1)!.protocol, /Zero-shot/);
  assert.equal(batch.scores.filter((s) => s.model === 'Random').length, 0);
});

const superclueMarkdown = `
### SuperCLUE总排行榜（2023年12月）
| 排名 | 模型 | 机构 | 总分 | OPEN多轮<br/>开放问题 | OPT三大<br/>能力客观题 | 使用 |
|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| 1 | 模型甲 | 实验室 | 90 | 86 | 95 | API |
### SuperCLUE-OPEN多轮开放问题排行榜（2023年12月）
| 排名 | 模型 | 机构 | OPEN多轮<br/>开放问题 | 工具<br/>使用 | 使用 |
|:-:|:-:|:-:|:-:|:-:|:-:|
| 1 | 模型甲 | 实验室 | 86 | 90 | API |
### SuperCLUE-OPT三大能力客观题排行榜（2023年12月）
| 排名 | 模型 | 机构 | OPT分数 | 中文<br/>特性 | 使用 |
|:-:|:-:|:-:|:-:|:-:|:-:|
| 1 | 模型甲 | 实验室 | 95 | 93 | API |
### SuperCLUE十大基础能力排行榜（2023年12月）
| 模型 | 计算 | 代码 |
|---|---|---|
| 模型甲 | 91 | 94 |
### SuperCLUE开源模型排行榜（2023年12月）
| 排名 | 模型 | 机构 | 总分 |
|:-:|:-:|:-:|:-:|
| 1 | 模型甲 | 实验室 | 90 |
### 23-11月测评改进
`;

test('SuperCLUE avoids duplicate total and subset views, retains access mode and organization on submetrics', () => {
  const batch = parseSuperclue(superclueMarkdown);
  assert.equal(batch.scores.length, 7);
  assert.deepEqual(
    batch.scores.map((s) => s.value),
    [90, 86, 90, 95, 93, 91, 94],
  );
  assert.ok(batch.scores.every((s) => s.organization === '实验室' && s.notes?.includes('API')));
  assert.ok(batch.scores.every((s) => s.unit === 'score' && s.version === '2023-12 published results'));
});

test('Agent source separates three capabilities and individual tasks, rejects missing tables', () => {
  const markdown = `
## 排行榜
### SuperCLUE-Agent三大能力
| 序号 | 模型 | 机构 | 工具使用 | 任务规划 | 长短期记忆 |
|:-:|:-:|:-:|:-:|:-:|:-:|
| 1 | 模型甲 | 实验室 | 90.23 | 81.88 | 66.67 |
### SuperCLUE-Agent十大基础任务
| 模型 | 总分 | 任务分解 | 多文档QA |
|:-:|:-:|:-:|:-:|
| 模型甲 | 80.56 | 76.15 | 67.97 |
## 示例
`;
  const batch = parseSuperclueAgent(markdown);
  assert.equal(batch.scores.length, 6);
  assert.equal(new Set(batch.scores.map((s) => s.protocol)).size, 2);
  assert.ok(batch.scores.every((s) => s.organization === '实验室'));
  assert.throws(
    () => parseSuperclueAgent(markdown.replace('### SuperCLUE-Agent十大基础任务', '### changed')),
    /Incomplete SuperCLUE/,
  );
});

test('Chinese source batches pass database contract validation and are local-only', () => {
  const data = parseCeval(cevalMarkdown);
  const pack = { data, artifacts: [], at: '2026-12-22T00:00:00Z', digest: sha(JSON.stringify(data)) };
  const source = sources.find((s) => s.id === 'c-eval')!;
  assert.doesNotThrow(() => validatePack(source, pack));
  assert.equal(sources.length, 4);
  assert.ok(sources.every((s) => s.policy === 'local' && s.author && s.notice && s.terms));
});
