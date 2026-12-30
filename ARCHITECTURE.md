# ARCHITECTURE.md — 天府 v2.0 GMAS 系统架构

用最简单的话概括：这是一个**本地能记账、云端只看脱敏结果**的双模式应用，核心逻辑拆在 `server.py` 与 `engines/` 14 个小模块里，没有数据库，也没有前端构建工具。

> 快速上手看 [README.md](README.md) · 协作约定看 [AGENTS.md](AGENTS.md) · 界面规范看 [DESIGN.md](DESIGN.md) · 接口与运维看 [TECHNICAL.md](TECHNICAL.md)

---

## 1. 一张图看懂双模式架构

```mermaid
flowchart LR
    subgraph Local["本地全功能模式（localhost:1001）"]
        B1["浏览器"] --> S["Flask server.py + engines/"]
        S --> D1["data/*.json（真实账本，本地忽略）"]
        S --> YF["Yahoo Finance / FRED"]
    end

    subgraph CI["GitHub Actions 自动预计算"]
        SEC["5 个 GitHub Secrets（plain 或 gz:）"] --> C["compute.py --cloud"]
        C --> G["public_gate 白名单校验"]
        G --> OUT["data/computed/*.json（50 个脱敏文件）"]
    end

    subgraph Cloud["GitHub Pages 只读模式（github.io）"]
        B2["浏览器"] --> P["静态托管（index.html + js/main.js）"]
        P --> OUT
        P --> BT["data/backtest/*.json（14 个回测文件）"]
    end

    D1 -. "sync-secrets.sh（手动或 pre-push）" .-> SEC
```

| 模式 | 如何触发 | 读哪里 | 能写吗 |
|---|---|---|---|
| **本地模式** | `localhost:1001` | `/api/*`（实时读取 `data/*.json`） | 可以（增删改、同步分红、生成执行建议） |
| **只读验收模式** | 启动时加 `GMAS_READ_ONLY=1` | `/api/*`（禁用写操作与自动定档） | 不可以（返回 405） |
| **云端模式** | 访问 `github.io` 域名 | `./data/computed/*.json`（按 `version.json` 缓存失效） | 不可以（金额、`shares`、`commission`、`id` 已脱敏） |

---

## 2. 模块怎么分

### 后端：`server.py` + `engines/`（14 个模块）

`server.py`（约 4,625 行）负责 Flask 入口、本地账本读写、行情拉取与缓存、公司行为同步、以及 `v1.3.1` 历史逻辑。GMAS v2.0 与云端安全能力全部拆在 `engines/` 中：

| 模块 | 一句话职责 |
|---|---|
| `gmas_engine.py` | 五维指标、风险开关与四档目标权重纯函数（无 I/O） |
| `gmas_rebalance.py` | 漂移 `ΔW` 与 8% 死区调仓判定 |
| `gmas_market.py` | 行情辅助校验与日线对齐 |
| `gmas_live.py` | 美东交易日历（`XNYS`）、收盘切点、Yahoo 串行拉取与缓存 |
| `gmas_history.py` | 月末正式定档快照、历史修订与执行事件关联 |
| `gmas_orders.py` | 账本余额校验、先卖后买建议清单与模拟入金推演 |
| `gmas_api.py` | `/api/gmas/*` 本地路由注册与来源限制 |
| `gmas_routes.py` | 统一公开路由表、时期/周期参数分派 |
| `account_nav.py` | 分时期（`all / v131 / gmas`）净值、TWR/MWRR、回撤与风险指标（主基准 `QQQ`） |
| `m4_review.py` | 实盘复盘、压力测试与 `v1.3.1` 归档只读查询 |
| `gmas_public.py` | 严格白名单脱敏投影（只允许公开字段，剔除金额、`id` 与备注） |
| `public_gate.py` | 发布门禁（校验文件齐全、批次摘要与 Git 对象内容） |
| `cloud_inputs.py` | 5 个 Secrets 的 `plain` / `gz:` 编解码、摘要校验与上传 |
| `local_service.py` | 本地服务辅助校验 |

### 前端：`index.html` + `js/`

- `index.html`：唯一入口页，包含布局、样式令牌（方案 A 冷石板 + 夜间模式）以及弹窗（点击左上角「天府计划 2.0 GMAS」弹出 `#modalStrategyIntro` 策略简介、`#modalMethodology` 口径说明等）。
- `js/common.js` + `js/tabs/{returns,allocation,history,signals,review}.js`：按 5 个页面拆分的源码模块。
- `js/main.js`：由 `python3 scripts/concat_js_modules.py` 拼接生成的最终模块（同时把同一段业务脚本更新进 `preview/index.html` 离线模拟演示页）。
- CDN 依赖：Tailwind CSS、Chart.js 4.4.1、Font Awesome 6.5.1。

---

## 3. 数据文件与公开产物

| 分类 | 位置 | 是否进 Git | 说明 |
|---|---|---|---|
| **原始敏感账本** | `data/trades.json`、`data/fund_records.json`、`data/model_state.json`、`data/signal_history.json` | 否 | 真实流水与状态；本地备份、通过 `sync-secrets.sh` 进 Secrets |
| **GMAS 私有状态与缓存** | `data/gmas_*.json*`、`data/price_cache.json`、`data/quantile_cache.json` | 否 | 含正式月度快照、行情缓存与 `gmas_v131_archive.json` 冻结归档 |
| **预计算公开数据** | `data/computed/*.json`（50 个文件） | 是 | 由 `compute.py` 生成并通过 `public_gate`，`version.json` 记录 `batch` 哈希 |
| **历史回测静态文件** | `data/backtest/*.json`（14 个文件） | 是 | 含 `gmas-20y-*`（5 个）与 `v1.3.1-{10,20,30}y-*`（9 个），前端直读 |

---

## 4. CI 自动刷新节奏与并发策略

`.github/workflows/compute.yml` 使用 `actions/checkout@v7` 与 `actions/setup-python@v7`（Node.js 24，Python 3.11，`timeout-minutes: 10`）：

| cron (UTC) | 对应场景 | 说明 |
|---|---|---|
| `7,22,37,52 13-21 * * 1-5` | 美股盘中（覆盖夏令时与标准时） | 每 15 分钟错峰触发，刷新当日盘中基准日 |
| `17 22 * * 1-5` | 美股收盘后约 2 小时 | 终版收盘快照兜底 |

**核心可靠性设计：**
- `concurrency: compute-data-main`（`cancel-in-progress: false`）串行执行，避免多任务相互覆盖。
- 瞬时行情/网络失败时，`compute.py --cloud` 内部自动重试 1 次（每次拷贝全新 `env`，不泄漏异常细节，仅输出白名单 `BATCH_REJECTED:<code>`）。
- 推送 `data/computed/` 若撞上并发提交，工作流**不会 rebase 旧产物**，而是 `git fetch` 后仅在非 `data/computed/` 无改动时切到最新 `FETCH_HEAD` 重新计算（最多 3 轮）。

---

## 5. 测试与质量门禁

`tests/` 共 **37 个 pytest 文件**，涵盖：
- 云端安全与门禁：`test_cloud_sensitive.py`、`test_public_gate.py`、`test_pre_push_hook.py`、`test_m5_cloud.py`、`test_pre_cutover_launch.py`、`test_compute_workflow_cron.py`
- 策略与账本：`test_gmas_m1.py`、`test_gmas_m2.py`、`test_m4_{ledger,nav,review}.py`、`test_m5_drill.py`、`test_cutover.py`、`test_corp_actions.py`
- 浏览器回归（需 `GMAS_UI_DEPS`）：`test_gmas_m3.py`、`test_m4_browser.py`、`test_m4_ledger.py::test_paste_edit_filtered`
- 历史回测、基准与指标：`test_backtest_*.py`、`test_quantile_engine.py`、`test_risk_metrics.py`、`test_composite_benchmark.py` 等
