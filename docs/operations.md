# 运行维护说明

## 1. 运行环境

建议使用 Node.js 24.12.0 或更高版本。从项目根目录运行采集与网站命令，确保进程可读写根目录下的数据目录。Next.js 运行环境需要持久化磁盘。

```bash
node --version
npm ci
npm run crawl
npm run build
npm start
```

`npm start` 默认监听 `127.0.0.1:3000`，开发模式使用 `npm run dev`。启动后可访问 [主页](http://localhost:3000/) 和 [数据来源](http://localhost:3000/sources)。

## 2. 采集命令

| 命令 | 用途 |
| --- | --- |
| `npm run crawl -- --list` | 列出数据源 ID、名称、授权策略 |
| `npm run crawl` | 采集所有已实现的来源，按有效期复用 HTTP 缓存 |
| `npm run crawl -- --refresh` | 忽略缓存有效期并重新检查上游资源。具备 ETag 或 Last-Modified 的资源会执行条件请求 |
| `npm run crawl -- --only=hf-community,openevals` | 仅运行指定采集器，构建快照时包含其余来源上一次成功的数据 |
| `npm run crawl -- --refresh --only=arena,arena_history,epoch` | 更新 Arena 最新榜、文本总榜历史快照和 Epoch AI 成绩及版本发布日期 |
| `npm run crawl -- --offline` | 从已有 HTTP 缓存重新执行解析及 SQLite 构建。缺少缓存的来源会显示失败并尝试保留旧来源数据 |
| `npm run crawl -- --rebuild` | 仅从既有标准化数据包构建 SQLite 快照，跳过各来源采集器与原始文件解析 |
| `npm run export` | 从当前 `open.sqlite` 重新生成同一快照的开放导出文件 |

各适配器依据登记的来源许可和入口使用公开 API、榜单网页或公开成绩文件。部分适配器会在采集时复查上游许可声明。HTTP 通用模块实施同域限速、下载大小上限、超时与有限重试，并将 ETag、Last-Modified、SHA-256 和获取时间附在缓存记录中。缺少可用请求入口、授权不明或存在源站限制的内容按失败或仅链接状态记录。

本轮采集的实际范围通过来源页查看。Every Eval Ever 采用其公开 aggregate viewer 每集合最多 100 行的样本，MTEB 选择代表性模型与任务，Arena 读取各配置的最新正式分组。自动发现的模型卡候选只限适配器登记的官方组织近期仓库，且自动提取结果留待审阅。

模型趋势使用 `scores.model_released` 保存 Epoch AI 版本发布日期，`reported` 保留来源的记录日期。旧快照更新时应重跑 `epoch` 采集器。历史月榜由 `arena_history` 从同一修订版的 Text full 和 latest 文件核对行数，选择此前各月最后一份 overall 榜单。最新月份由 `arena` 提供。两个来源分开署名，查询时按月去重，月份缺失时图表保留空档。

## 3. 每日更新

[scripts/daily.sh](../scripts/daily.sh) 可在任意工作目录调用。它进入项目根目录并运行一次 `npm run crawl -- --refresh`，继承采集器的数据完整性检查与并发锁。

以下示例为部署时配置 Cron 的可选方式。假定项目位于 `/srv/ai-benchmark-vision`，已通过 `npm ci` 安装依赖，并且任务用户的 PATH 包含 Node.js 和 npm。

```bash
# 先手动执行一次，确认当前用户具备环境与数据目录权限。
/srv/ai-benchmark-vision/scripts/daily.sh

# 准备定时任务日志目录。
mkdir -p /srv/ai-benchmark-vision/logs
```

在对应任务用户的 crontab 中可加入每天凌晨 3:15 的任务，按服务器时区配置。

```cron
15 3 * * * /srv/ai-benchmark-vision/scripts/daily.sh >> /srv/ai-benchmark-vision/logs/daily.log 2>&1
```

脚本执行一次后退出，允许传入如 `--only=arena,epoch` 的额外采集参数。无需让脚本维持后台进程。源站资源支持条件请求时只获取变更后的响应，不支持时会重新读取资源。采集器按来源验证整个标准化数据包，保留版本摘要与历史数据包。

网站进程通过当前快照指针惰性读取最新数据，成功更新后一般无需重启网站。生成的数据库及导出文件采用同一快照目录，切换前进行完整性及外键检查。

## 4. 快照管理与故障排查

| 路径 | 说明 |
| --- | --- |
| `data/cache/http/` | 原始响应缓存、资源 SHA-256、HTTP 验证字段和获取时间 |
| `data/cache/packs/` | 每来源最近成功的标准化数据包、失败记录及 `runs.jsonl` 采集日志 |
| `data/cache/packs/history/` | 内容摘要变化时保留的历史数据包 |
| `data/generated/current` | 当前已校验快照的目录名称 |
| `data/generated/<快照>/local.sqlite` | 本地研究库 |
| `data/generated/<快照>/open.sqlite` | 可用于公开展示及下载的筛选库 |
| `data/generated/<快照>/NOTICE.txt`、`SOURCES.json` | 开放来源署名、原始许可、来源版本和导出文件校验值 |
| `data/local/` | 研究阶段试采文件，例如 `benchmark-pilot.sqlite`。正式采集器不依赖它 |

数据目录已加入 Git 忽略规则。

### 判断更新是否成功

- 单来源采集失败时保留原有成功数据包，该来源状态为 `stale`。首次失败时为 `failed`。仅链接的来源为 `link`。
- 同一来源成绩数或 Benchmark 数量比上一版下降超过 25% 时保留旧数据包。检查原始入口和数据口径后，只有确定是上游正常删除或更正时，才对指定来源使用 `--accept-drop` 接受下降。
- 单个来源失败，其他来源可能仍正常生成并发布新快照。采集命令以非零状态退出，部署任务应记录该异常并检查来源页。若没有可用评测数据或最终数据库完整性检查失败，当前快照指针不前移。

采集器使用 `data/generated/crawl.lock` 避免多个更新进程并发。若上次采集被强制终止并遗留锁文件，先检查文件中的进程 PID 和当前进程列表，确认采集进程不存在后再清理锁文件，随后重新执行指定采集任务。

正式采集器保留最近三个生成的完整快照目录。需要保留的归档及原始缓存可置于独立非公开备份目录。备份时同时保存 `data/cache` 和 `data/generated`，便于在源站不可访问时恢复。

### 检查本地 SQLite

已经存在正式快照且本机安装 `sqlite3` 时，可在项目根目录执行只读检查。

```bash
snapshot=$(cat data/generated/current)
sqlite3 -readonly "data/generated/$snapshot/local.sqlite" \
  "PRAGMA integrity_check; PRAGMA foreign_key_check;"
sqlite3 -readonly "data/generated/$snapshot/open.sqlite" \
  "SELECT key,value FROM metadata ORDER BY key;"
```

## 5. HTTP API

下列均为只读 GET 路由。报告统计和成绩查询都遵循服务器的 `VISION_PUBLIC` 环境变量。

| 接口 | 查询参数与用途 |
| --- | --- |
| `/api/summary` | 当前快照时间、范围、评测数、模型数、报告数、成绩数和来源清单 |
| `/api/scores` | `benchmark` 为评测 ID，`source` 可选择来源，`protocol` 可选择其协议 ID。返回协议列表、所选协议及成绩 |
| `/api/trends` | `basis` 选 `release`（模型发布日，默认）、`record`（评测记录日）或 `arena`（Arena 文本总榜月度快照）。前两者支持 `benchmark` 和 `protocol`。返回可选协议、所选协议和有日期的原始成绩，页面按筛选条件分组 |
| `/api/detail` | `type=benchmark\|source\|report` 与 `id`，查看评测来源、来源快照文件、署名或报告定位 |
| `/api/compare` | `source` 为来源 ID，`model` 提供两至四个不同的精确模型名称。返回模型间均有同协议、独立可比较成绩的轴 |
| `/api/download` | `file` 选择 `scores.csv`、`scores.jsonl`、`open.sqlite`、`NOTICE.txt`、`SOURCES.json` 或完整开放包 `benchmark-vision-open.zip` |

使用 curl 查看摘要、Terminal-Bench 成绩及开放数据包清单。

```bash
curl -fsS http://127.0.0.1:3000/api/summary
curl -fsS 'http://127.0.0.1:3000/api/trends?basis=release&benchmark=gpqa_diamond'
curl -fsS --get http://127.0.0.1:3000/api/scores \
  --data-urlencode 'benchmark=terminal_bench' \
  --data-urlencode 'source=harbor_terminal_4_1'
curl -fsS --get http://127.0.0.1:3000/api/download \
  --data-urlencode 'file=SOURCES.json'
```

可先从来源清单取得来源 ID，从成绩接口取得协议及模型名称，再调用对比接口。空查询结果表示该快照没有所需成绩或符合条件的协议。未知运行条件的成绩保留来源名次及原始值，并且不参加跨模型排名计算。

## 6. 公益网站部署与数据授权

本地研究模式默认读取 `local.sqlite`。对外提供网页服务前设置 `VISION_PUBLIC=1`，服务端将选用 `open.sqlite`，包括概览、评测页面、成绩 API 与比较 API。默认监听回环地址，可以在外层配置独立的 HTTPS 反向代理。项目运行于需要持久化磁盘的 Node.js 进程。

```bash
npm ci
npm run crawl
npm run build
VISION_PUBLIC=1 npm start
```

通过 `/api/summary` 验证 `scope` 为 `open`，再开放网站代理入口。研究站点的历史报告和其他 `local` 来源不会出现在公开库中，因此两个模式显示的数据规模有所不同。

下载接口始终读取开放库及其导出文件。开放库由 `open` 来源及获准导出的成绩组成，`noExport` 记录会被排除。每个数据来源仍享有适用的独立许可。提供开放成绩时应同时保留原始作者、来源地址、许可证和修改说明。

数据包包含 `SOURCES.json` 与 `NOTICE.txt`，其中记录当前快照的来源和下载文件的 SHA-256。网站的反向代理应仅转发 Next.js 应用路由，并使原始 HTTP 缓存、标准化内部数据包与 `local.sqlite` 保持在私有工作目录。网站代码按 GPL v3 开源，第三方数据遵守文件随附条款。
