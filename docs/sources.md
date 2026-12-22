# 数据源与试采记录

核对日期为 2026-12-22。本文区分已经读入本地样本的记录、只检查过元数据或文档的入口，以及暂时只提供链接的来源。[返回实施方案](plan.md)

## 本地实际样本

工作区内的 `data/local/benchmark-pilot.sqlite` 是供复核的研究样本，已在 Git 中忽略。没有运行公开服务、批量镜像网站或下载评测题库。样本中的 `source_files` 记录输入地址与 SHA-256，`notices` 保留来源及许可说明。此文件混有待核实再分发条件的数据，不作为开源下载包。

| 数据 | 本次实际读取 | 使用时要注意 |
|---|---|---|
| [Benchmark Radar 报告登记表](https://github.com/ktwu01/benchmark-radar/blob/v0.18.0/data/model_cards.yml) | 121 份报告、463 个评测定义、1,919 个去重组合 | 370 项出现在报告中。保留 `basis`、`compiled_from` 和每条关系的 `tracker` 标记，尚未逐份原文核验 |
| [Benchmark Radar 文档成绩](https://github.com/ktwu01/benchmark-radar/blob/v0.18.0/data/benchmark_scores.yml) | 931 条数字观测，涉及 131 个评测 ID | 包含模型报告及其他来源文档，存放于 `radar_scores`，保留指标和协议 |
| [HF Community Evals 目录](https://huggingface.co/api/datasets?filter=benchmark:official)和[榜单 API](https://huggingface.co/docs/hub/en/leaderboard-data-guide) | 目录返回 70 个数据集，试采其中 12 个接口、815 条成绩、320 个不同模型 ID | 791 条附来源 URL，24 条未附。815 条的 `verified` 均为 false，表示该接口未标记独立验证。数据集标签、榜单名称和单条成绩验证状态分别处理 |
| Aider 的 [Edit](https://github.com/Aider-AI/aider/blob/main/aider/website/_data/edit_leaderboard.yml)、[Polyglot](https://github.com/Aider-AI/aider/blob/main/aider/website/_data/polyglot_leaderboard.yml)、[Refactor](https://github.com/Aider-AI/aider/blob/main/aider/website/_data/refactor_leaderboard.yml) | 98、69、14 条，共 181 次运行 | 记录题数和编辑格式，首次与第二次通过率分列。Refactor 没有第二次通过率。[项目许可](https://github.com/Aider-AI/aider/blob/main/LICENSE.txt)为 Apache-2.0 |
| [Benchmark Saturation CSV](https://github.com/evaleval/benchmark-saturation/blob/main/data/manual_annotation_data.csv) | 过滤无名称的空记录，提取 60 项评测的名称、指标和 Top 5 均值 | 供考察饱和度，不能充当全量模型成绩。保留 [MIT 声明](https://github.com/evaleval/benchmark-saturation/blob/main/LICENSE) |

### 重跑试采

[TypeScript 试采脚本](../research/hf-probe.ts)使用 Node.js 内置的 [TypeScript 支持](https://nodejs.org/api/typescript.html)与 [SQLite](https://nodejs.org/api/sqlite.html)。在项目根目录执行，建议用 Node.js 24.12+ 或 26。本次实测为 26.15.0。第一行默认采集 12 个接口，第二行仅采指定榜单，任选一种即可。

```sh
node research/hf-probe.ts
node research/hf-probe.ts cais/hle SWE-bench/SWE-bench_Verified
```

脚本将结果写到独立的 `data/local/hf-probe.sqlite`，不修改历史样本。按来源串行请求，间隔一秒。每个非空且符合预期的响应独立提交。保留源站名次，同时忽略同分组内的名次互换。试采时 GPQA 两条 67.1 分的成绩曾交换第 105 和 106 名。分数、同分组占据的名次集合、来源或备注改变则保留新快照。请求失败不会覆盖旧数据。403 或 429 会停止该批请求，异常时退出码为非零。它只验证公开成绩 API，未提供定时调度、全目录同步或公开导出功能。

### 可直接复查的 SQL

用 SQLite 只读打开 `data/local/benchmark-pilot.sqlite` 后执行。下列第一条查询比较时间窗，第二条追溯全期采用 Terminal-Bench 的报告，第三条检查 HF 采集覆盖。

```sql
SELECT period, name, adopted, total, pct, adoption_rank
FROM adoption
WHERE benchmark_id IN ('terminal_bench', 'livecodebench')
ORDER BY period, name;

SELECT r.published, r.organization, r.model, r.url, r.basis, m.tracker
FROM reports AS r JOIN mentions AS m ON m.report_id = r.id
WHERE m.benchmark_id = 'terminal_bench'
ORDER BY r.published, r.id;

SELECT * FROM hf_coverage ORDER BY score_rows DESC;
```

### 参照库的七个来源

以下是 [v0.18.0 发布说明](https://github.com/ktwu01/benchmark-radar/releases/tag/v0.18.0)与[快照登记表](https://github.com/ktwu01/benchmark-radar/blob/v0.18.0/data/leaderboard_snapshots.yml)的历史口径。六个快照中声明的 13,068 条成绩加上文档成绩文件的 931 条，合计 13,999 条。表中目录按来源相加，同一评测可能重复。样本库的 `radar_inventory` 只保存各来源的汇总数。

| 来源 | 目录记录 | 成绩记录 | 推荐处理 |
|---|---:|---:|---|
| [Claire Radar](https://github.com/Claire1217/benchmark-radar#license-status) | 2,447 | 0 | 项目声明尚未选择开放数据许可，先保留链接 |
| [LLM Stats](https://llm-stats.com/benchmarks/) | 687 | 5,544 | [网站条款](https://llm-stats.com/legal/terms-of-service/)允许署名并回链复用网页材料。[API 方案](https://llm-stats.com/developer)对再分发另有限制，免费与 Builder API 返回值不打包。网页采集前核实访问规则 |
| [模型报告及文档](https://github.com/ktwu01/benchmark-radar/blob/v0.18.0/data/model_cards.yml) | 463 | 931 | 用于历史校验，逐步从实验室官方材料独立采集 |
| [OpenCompass Hub](https://hub.opencompass.org.cn/home) | 461 | 0 | 补充评测名和论文链接。[CompassRank](https://rank.opencompass.org.cn/leaderboard-llm-v2)成绩另行核对下载与再发布许可 |
| [Benchmark Saturation](https://github.com/evaleval/benchmark-saturation) | 60 | 297 | 接入原始 CSV，保留来源、版本及说明 |
| [Artificial Analysis](https://artificialanalysis.ai/data-api) | 25 | 7,050 | 免费 API 限内部使用，[网站条款](https://artificialanalysis.ai/terms-of-use)限制自动采集。首版仅链接 |
| [Aider](https://aider.chat/docs/leaderboards/) | 3 | 177 | 直接读取项目 YAML。历史快照的成绩条数与本次原始运行条数定义不同，需核对筛选条件 |
| **合计** | **4,146** | **13,999** | 参照库的发布数字，未经跨来源去重 |

[Benchmark Radar 当前条款](https://github.com/ktwu01/benchmark-radar/blob/main/LICENSE-CONTENT.md)要求自动抓取官网和批量再分发获得书面许可。公益署名不替代这项要求。[v0.18.0 随附条款](https://github.com/ktwu01/benchmark-radar/blob/v0.18.0/LICENSE-CONTENT.md)将当时的数据文件列为 MIT，同时保留第三方条款。本次只用 GitHub 固定版本文件做历史研究，不接入对官网的定时爬取。保留 [Wu 等的论文](https://arxiv.org/abs/2609.11115)、[Jason Wei 的汇编](https://x.com/_jasonwei/status/2120283338640621826)与原始报告出处。

## 正式采集队列

### 第一批优先接入的结构化来源

| 来源 | 已确认的入口与适用范围 | 接入策略 |
|---|---|---|
| [HF Community Evals](https://huggingface.co/docs/hub/en/leaderboard-data-guide) | 目录按 `benchmark:official` 发现，按 `/api/datasets/{dataset_id}/leaderboard` 取成绩 | 扩展到许可允许、协议可解析的活跃榜单。记录模型 ID、成绩文件、原始链接、验证标记。不能拿数据集标签替代成绩再分发授权 |
| [OpenEvals](https://huggingface.co/datasets/OpenEvals/leaderboard-data) | 已核对 Parquet 元数据，105 个模型行、11 个单项分数字段，标注 MIT | 用于交叉检查。另附 JSON 自述有 73 个模型和 12 项评测，两种文件不能假设同步。按文件记录版本与更新时间 |
| [Arena](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) | 已核对 26 个配置，区分 latest 和 full，数据页标注 CC BY 4.0 | 先同步 latest，单独展示偏好排名、票数和置信区间。按分组和日期回填历史，保留署名 |
| [Epoch AI](https://epoch.ai/benchmarks/use-this-data) | 官方 CSV 下载及客户端，自有数据按署名条款复用 | 接独立评测和时间序列。外部项目的数据继续执行各自条款，按记录筛选 |
| [Every Eval Ever](https://huggingface.co/datasets/evaleval/EEE_datastore) | 已读 [2026-12-21 清单入口](https://huggingface.co/datasets/evaleval/EEE_datastore/blob/main/flat/latest_manifest.json)，其中有 184,803 个聚合文件 | 按清单哈希增量处理。文件数与成绩数不同。集合标为 MIT，单条仍按原始来源处理，不采逐题输出 |
| [MTEB](https://github.com/embeddings-benchmark/results#license) | 成绩仓库明确 CC0，已查看 [Parquet 分片元数据](https://huggingface.co/datasets/mteb/results) | 按检索、向量、重排任务扩展，记录模型修订、语言、子集和切分。以有明确许可的结果文件为发布依据 |

### 六项重点原榜

本表记录官方入口。试采 HF 行与读取原榜是两种不同的证据。网页仓库、评测程序、题库和成绩文件可能采用不同条款。

| 项目 | 优先入口 | 比较或公开前需要落实 |
|---|---|---|
| Terminal-Bench | [官方榜](https://www.tbench.ai/)、[Harbor](https://hub.harborframework.com/orgs/terminal-bench/datasets/terminal-bench/5/leaderboard)、[2.0 提交库](https://huggingface.co/datasets/harborframework/terminal-bench-2-leaderboard) | 区分 2.0、2.1、4.x，保留 Agent、试验次数、资源预算和子集。2.0 提交库标为 Apache-2.0，新榜单另核，不采轨迹 |
| HLE | [官方榜单](https://www.lastexam.ai/)、[公开成绩接口](https://huggingface.co/api/datasets/cais/hle/leaderboard) | 区分正式版、Rolling、Diamond、工具开关及推理预算。只处理成绩和引用，不接触受限题库 |
| SWE-bench Verified | [官网 JSON](https://github.com/SWE-bench/swe-bench.github.io/blob/master/data/leaderboards.json)、[网站许可](https://github.com/SWE-bench/swe-bench.github.io/blob/master/LICENSE) | 区分 Verified、Lite、Multimodal 与评测框架。网站仓库标为 CC BY-NC 4.0，保留非商业条件，不并入通用开放包 |
| SWE-bench Pro | [Scale](https://labs.scale.com/leaderboard/swe_bench_pro)、[项目版本](https://github.com/scaleapi/SWE-bench_Pro-os) | 分开 V1、V2、HARD-51、公开及私有子集。正式榜成绩的批量再发布条件尚未确认，先链接 |
| OSWorld | [Verified 工作簿](https://github.com/OS-World/OS-World.github.io/blob/main/static/data/osworld_verified_results.xlsx)、[2.0](https://osworld-v2.xlang.ai/) | 原版、Verified、2.0 分开，记录任务数与部分得分方式。[网站声明](https://github.com/OS-World/OS-World.github.io)为 CC BY-SA 4.0，另核工作簿范围 |
| LiveCodeBench | [分场景 JSON](https://github.com/LiveCodeBench/livecodebench.github.io/tree/main/src/mocks)、[榜单](https://livecodebench.github.io/leaderboard.html) | 保留代码生成、执行、修复及测试生成的时间范围和 pass@k。[网站声明](https://github.com/LiveCodeBench/livecodebench.github.io)为 CC BY-SA 4.0，另核成绩文件范围 |

后续历史补录可用 [Open LLM Leaderboard 归档](https://huggingface.co/datasets/open-llm-leaderboard/contents)和 [Stanford HELM 发布目录](https://crfm-helm.readthedocs.io/en/latest/downloading_raw_results/)。接入前先检查 Every Eval Ever 是否已收录对应运行，确认发布许可后再加入下载包。

## 开源交付边界

每条数据记录原始发布方、链接、版本、提取时间、许可依据、改动说明和复核状态。开源包附 `SOURCES.json`、`NOTICE` 和对应许可文本，要求相同方式共享的来源单独打包。仅允许非商业展示或未确认再分发条件的来源不进入通用数据包。限制同时适用于导出接口、前端传输和数据库下载。撤回时通过来源 ID 定位受影响行，重建新快照并记录变更。
