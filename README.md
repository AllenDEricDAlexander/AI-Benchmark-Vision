# AI Benchmark Vision

AI Benchmark Vision 是公益、开源的 AI 评测数据分析项目。网站汇集公开模型发布报告、官方评测榜单和开放数据库的汇总成绩，提供 Benchmark 采用率、排名变化、模型成绩查询及可追溯的数据下载。

采用率按独立报告统计，模型成绩按评测版本、子集、指标、协议与来源查询。缺少完整运行协议的成绩保留原始数据和出处，页面仅展示来源记录。

## 快速开始

运行环境为 Node.js **24.12.0 或以上**、npm，以及可保存数据快照的本地磁盘。项目使用 Next.js、React、TypeScript、Ant Design、ECharts、SQLite。采集命令只需访问相应的公开数据入口。

```bash
npm ci
npm run crawl
npm run build
npm start
```

浏览器访问 [http://localhost:3000](http://localhost:3000)。首次采集时间取决于来源数量、网络情况和限速，每个数据源的进度会显示在终端。采集后查看 [来源与下载](http://localhost:3000/sources)，确认成功、失败、陈旧快照和仅链接的来源。

开发模式使用 `npm run dev`。代码修改后可以执行以下检查。

```bash
npm run typecheck
npm test
npm run build
```

## 数据报表

| 页面 | 功能 |
| --- | --- |
| `/`、`/overview` | 数据概览、报告采用率、季度或年度对比、评测分类和排名变化 |
| `/benchmarks` | 搜索评测、查看版本与来源、浏览采用情况 |
| `/scores` | 按 Benchmark 和来源选择协议、查询模型成绩、对比可比结果 |
| `/trends` | 按模型系列或厂商对比不同代际的折线和同期各型号散点，查看历史榜单与原始记录 |
| `/labs` | 浏览发布机构及其评测采用情况 |
| `/reports` | 查看固定参考报告、待审模型卡与原文证据 |
| `/sources` | 核对采集时间、数据条数、许可、署名、失败信息及开放下载文件 |

研究样本采用 Benchmark Radar **v0.18.0** 固定历史报告集合，保留其引用和转录标记。正式采集器从固定版本数据文件复现历史结果，并从官方 Hugging Face 组织的公开模型卡发现新增候选材料。自动抽取的候选报告需经复核才能计入采用率。

### 模型趋势

打开 [GPT 系列](http://127.0.0.1:3000/trends) 默认为 Epoch AI 的 GPQA Diamond 评测。点选日期或散点可以查看该期各型号，点记录数可展开全部配置、发布日期、记录日和来源。例如 [GPT-5 同日发布的三个型号](http://127.0.0.1:3000/trends?period=2025-08-07) 和 [GPT、Claude 与 Gemini 对比](http://127.0.0.1:3000/trends?lines=GPT%7CClaude%7CGemini)。

- 每次只比较同一评测协议。模型发布日使用来源提供的版本日期，成绩可能来自之后的补测。评测记录日使用来源记录的运行、提交或报告日期。缺少相应日期的记录不进入该时间轴。
- 可同时选择一至四个系列或厂商。例如 GPT 包含 mini、nano 和 Pro 等版本，OpenAI 厂商视图还会纳入 o 系列及 GPT-OSS。厂商缺失时不把未知机构合成一个厂商。
- 每期先为每个型号取最佳实测配置，再选当期最佳或各型号等权均值。低分更优的指标取最小值。逐日按实际事件时间连线，月度、季度及年度缺期留空，只有一期时仅显示实测点。
- [Arena 月榜](http://127.0.0.1:3000/trends?basis=arena) 每个月只取一份 Arena Text Overall 公开榜单，最新月可能尚未结束。投票构成与评分方法会变化，应按当期偏好解读。可参阅 [Arena 数据集](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset)、[评分变更说明](https://arena.ai/blog/leaderboard-changelog/) 和 [Epoch AI 数据说明](https://epoch.ai/benchmarks/use-this-data)。

## 采集和更新

查看实际注册的数据源和授权策略。

```bash
npm run crawl -- --list
```

刷新所有已实现的来源，或指定热门评测来源。

```bash
npm run crawl -- --refresh
npm run crawl -- --only=hf-community,openevals,every-eval-ever
npm run crawl -- --only=epoch,arena,arena_history
```

已经同步的数据可通过本地缓存离线重建。

```bash
npm run crawl -- --offline
```

默认采集复用未过期的 HTTP 缓存。每次采集写入新的版本化 SQLite 快照，校验完成后切换网站读取的版本。失败来源有可用旧数据时会保留上次成功结果，并在来源页显示状态。

[scripts/daily.sh](scripts/daily.sh) 提供一次每日更新的命令入口，可接入服务器的定时任务。更多参数、API、故障排查和部署方法见 [运行维护说明](docs/operations.md)。

## 数据来源

| 来源 | 主要采集范围 |
| --- | --- |
| Benchmark Radar v0.18.0、官方模型卡 | 固定历史报告、已记录的文档成绩、待审模型卡候选 |
| Hugging Face Community Evals、OpenEvals | 官方 benchmark 目录、公开 leaderboard 成绩、单项汇总结果 |
| Every Eval Ever | 官方 aggregate viewer 的集合级 Parquet 样本及其原始引用信息 |
| Arena、Epoch AI | Arena 最新榜单分组、文本总榜历史月度快照、Epoch 内部汇总评测及版本发布日期 |
| Aider、Benchmark Saturation | 软件工程成绩和饱和度研究数据 |
| Terminal-Bench、SWE-bench、OSWorld、LiveCodeBench、HLE、ARC Prize | 官方独立榜单的已实现采集入口 |
| MTEB、Open LLM Leaderboard、LLM Stats | 代表性检索任务、历史榜单、网页评测目录与公开成绩 |

SWE-bench Pro 的 Scale 官网、Artificial Analysis、OpenCompass Hub、Claire Benchmark Radar 等授权或结构化数据入口仍待确认的来源提供官方链接。具体覆盖范围、结果、更新时间、许可证和失败详情均以网站来源页中的当次快照为准。

[初始试采记录与原始来源](docs/sources.md) 记录项目开发前的研究样本。[实施方案](docs/plan.md) 保留产品设计和统计口径。正式网站使用 `data/generated` 中由正式采集器生成的快照。它与 `data/local` 中研究阶段手动生成的 SQLite 样本独立。

## 数据许可和署名

项目代码沿用仓库的 [GPL v3 许可](LICENSE)。上游成绩、报告、评测目录和其他第三方材料继续遵循各自条款。

| 策略 | 含义 |
| --- | --- |
| `open` | 经来源条款核对后可纳入开放数据包，仍须保留署名与适用许可。单条记录可标记为排除导出 |
| `local` | 允许当前本地研究展示，批量开放再分发条件尚需核实 |
| `link` | 在来源目录提供官方引用及链接 |

默认启动为本地研究模式。对外部署时应设置环境变量，使网站、查询 API 读取仅包含开放来源与获准成绩的数据库。

```bash
VISION_PUBLIC=1 npm start
```

两种网站模式的下载功能均使用开放库。可直接[下载完整开放包](http://127.0.0.1:3000/api/download?file=benchmark-vision-open.zip)，内含 `open.sqlite`、`scores.csv`、`scores.jsonl`、`NOTICE.txt` 和含文件校验值的 `SOURCES.json`。再使用数据时请随同原始署名、数据链接与许可传播。

**引用**

- Wu 等，*Benchmark Radar* (2026)，[arXiv:2609.11115](https://arxiv.org/abs/2609.11115)。
- Jason Wei，2026 release-eval matrix，[汇编出处](https://x.com/_jasonwei/status/2120283338640621826)。
- EvalEval Coalition，*Every Eval Ever*，[arXiv:2606.14516](https://arxiv.org/abs/2606.14516)。

其他数据来源及原始作者见网站 `/sources` 和下载包随附的 `NOTICE.txt`、`SOURCES.json`。
