import type { Source } from './contract';
import { collectHf } from './community/huggingface';
import { collectOpenEvals } from './community/openevals';
import { collectEee } from './community/every-eval-ever';

export const sources: Source[] = [
  {
    id: 'hf-community',
    name: 'Hugging Face Community Evals',
    url: 'https://huggingface.co/api/datasets?filter=benchmark:official',
    author: 'Hugging Face · Official benchmark maintainers and evaluation contributors',
    license: 'Per-result upstream terms; redistribution not assumed',
    terms: 'https://huggingface.co/docs/hub/en/leaderboard-data-guide',
    policy: 'local',
    description:
      '官方 benchmark 注册目录及公开 leaderboard 成绩接口。保留提交来源、HF verified 标记、协议说明和同分名次。授权与评测版本按原始数据核对。',
    collect: collectHf,
  },
  {
    id: 'openevals',
    name: 'OpenEvals',
    url: 'https://huggingface.co/datasets/OpenEvals/leaderboard-data',
    author: 'OpenEvals · leaderboard-data contributors',
    license: 'MIT dataset; per-record upstream terms unconfirmed',
    terms: 'https://huggingface.co/datasets/OpenEvals/leaderboard-data',
    policy: 'local',
    description: '预聚合 Parquet 中的单项分数及模型信息。缺少原始运行协议的记录仅展示。',
    collect: collectOpenEvals,
  },
  {
    id: 'every-eval-ever',
    name: 'Every Eval Ever (EEE)',
    url: 'https://huggingface.co/datasets/evaleval/EEE_datastore',
    author: 'EvalEval Coalition · Every Eval Ever contributors (arXiv:2606.14516)',
    license: 'MIT collection; individual records remain subject to original terms',
    terms: 'https://huggingface.co/datasets/evaleval/EEE_datastore#license',
    policy: 'local',
    description:
      '官方 aggregate viewer Parquet，按集合保留至多 100 条汇总样本，记录原评测方、评测 ID、指标与上游条款。数据集全文与逐题输出不属于采集范围。',
    collect: collectEee,
  },
];
