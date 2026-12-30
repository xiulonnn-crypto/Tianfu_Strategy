# TECHNICAL.md — 天府 v2.0 GMAS 技术与运维参考

> 快速上手看 [README.md](README.md) · 系统结构看 [ARCHITECTURE.md](ARCHITECTURE.md) · 策略公式看 [STRATEGY_SPEC.md](docs/initiatives/UPG-GMAS-2.0-001/STRATEGY_SPEC.md) · 协作约定看 [AGENTS.md](AGENTS.md)  
> 本文示例均为演示数据，不含真实账户信息。

---

## 1. 接口速查

所有接口本地基址为 `http://localhost:1001`，写操作统一用 `POST` + `/update` 或 `/delete`。云端 `github.io` 只能读取 `data/computed/*.json`，不开放写接口。

### 1.1 账本与基础接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/version` | 返回版本、`gmas`、`schema_version`、`batch` 与能力标记 |
| GET / POST | `/api/fund-records` | 列出 / 新增出入金（新建自动生成 `f_*` `id`，同日同额触发 409 防重） |
| POST | `/api/fund-records/update`、`/delete` | 按 `index` 修改（保留原有 `id`）或删除 |
| GET / POST | `/api/trades` | 列出 / 新增交易（支持批量 `rows`，新建自动生成 `t_*` `id`，整组校验与防重） |
| POST | `/api/trades/update`、`/delete` | 按 `index` 修改（保留 `id`、`fund_id` 与自动公司行为元数据）或删除 |
| POST | `/api/corp-actions/sync` | 逐标的从 Yahoo 同步分红与拆股（可选 `{"symbol":"QQQM"}`，`auto: true`） |
| GET | `/api/trade-summary?period=<all\|year\|month>&era=<all\|v131\|gmas>` | 资金与佣金汇总 |
| GET | `/api/returns-overview?era=<all\|v131\|gmas>` | 收益卡片、曲线（对比 `QQQ`）、回撤与风险指标 |
| GET | `/api/monthly-returns?era=<all\|v131\|gmas>` | 月度收益热力矩阵数据 |
| GET | `/api/allocation` | 持仓权重、纯现金与偏离 |
| GET | `/api/asset-analysis/<symbol>` | 单标的走势、买卖点与归因 |

### 1.2 GMAS 与历史归档接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/gmas/settings` | 策略参数（默认 `v2_start_date=2027-01-04`、`deadband=0.08`） |
| GET | `/api/gmas/signals` | 当前监控候选（预计值）与最近月末正式定档 |
| GET | `/api/gmas/signal-history` | 正式月末档位历史 |
| GET | `/api/gmas/rebalance` | 当前可执行建议（仅本地核对后解锁；云端恒 `execution_allowed=false`） |
| GET | `/api/gmas/review?period=<all\|1m\|3m\|1y\|1y_roll>` | GMAS 实盘复盘 |
| GET | `/api/gmas/stress-test` | 极端情景矩阵与 30 日联合区块蒙特卡洛压测 |
| POST | `/api/gmas/{settings/update,rebalance/preview,execution/update,market/refresh,month-end/confirm}` | 仅限本机回环来源访问的写操作 |
| GET | `/api/archive/v131/{meta,signals,signal-history,reserve,review}` | `v1.3.1` 历史只读归档 |

兼容旧路由：`/api/signals`、`/api/signal-history`、`/api/strategy-review`、`/api/stress-test` 由 `engines/gmas_routes.py` 接管，**任何 GET 都不会改写旧模型状态**。

---

## 2. 关键数据格式与稳定 `id`

- **交易（`data/trades.json`）**：`date`、`symbol`、`action`（`买入`/`卖出`）、`price`、`shares`、`commission`、`type`（`定投`/`投弹`/`投机`/`现金管理`/`分红`/`合股拆股`/`再平衡`）。
  - 新建交易（含分红/拆股自动同步）由后端写入 `t_<16位hex>` `id`；可选关联 `batch_id`、`signal_month`、`strategy`、`rebalance_reason`、`fund_id`。
  - 公开脱敏输出把 `shares`、`commission`、`amount`、`gross_dividend_usd` 置为 `null`，并彻底剥离 `id` 与批次字段。
- **出入金（`data/fund_records.json`）**：`date`、`amount`、`note`；新建写入 `f_<16位hex>` `id`，更新时保留原有 `id`。
- **历史无 `id` 记录**：禁止批量重写或重编号；内部通过内容指纹回退引用。
- **分红 / 拆股语义**：`分红` 只加股数不加现金成本；`合股拆股` 为同日「卖出旧股数 + 买入新股数」，也不改变 `total_cost`。两者在 MWRR 外部现金流、佣金合计与加仓散点中排除。

---

## 3. 收益与策略口径（简明版）

- **主收益对比基准**：统一使用 `QQQ`；各周期起点取 `max(时段起始日, 时期起日, 首次持仓日)`（`1D` 卡片保留日级涨跌语义）。
- **无风险利率**：GMAS 时期使用 `IRX`（13 周美债），全账本与旧时期保留 `DGS1`（1 年期美债）。
- **TWR / MWRR**：逐日链乘剔除外部出入金影响用于和 `QQQ` 公平比较（TWR）；结合完整资金流求解个人实际资金加权回报（MWRR）。
- **GMAS 核心规则**：五资产 `QLD / QQQM / BRK.B / IAU / BOXX`；月末收盘确认档位，次月首个交易日执行；总漂移 `ΔW = Σ|目标ᵢ − 实际ᵢ|`（不除以 2，固定死区 `8%`）；`BOXX` 是证券，美元纯现金只进净值分母。完整公式见 [STRATEGY_SPEC.md](docs/initiatives/UPG-GMAS-2.0-001/STRATEGY_SPEC.md)。

---

## 4. 测试

仓库不维护单独的 `requirements-dev.txt`，测试工具使用 `pytest`；浏览器测试依赖本地缓存 `GMAS_UI_DEPS=/Users/wangyl/.cache/gmas-ui-deps`。

```bash
# 全量回归（含浏览器用例）
GMAS_UI_DEPS=/Users/wangyl/.cache/gmas-ui-deps python3 -m pytest -q

# 云端脱敏、门禁与 CI 速检
python3 -m pytest -q tests/test_cloud_sensitive.py tests/test_public_gate.py tests/test_m5_cloud.py tests/test_pre_cutover_launch.py tests/test_compute_workflow_cron.py

# 账本、切盘与回滚演练
GMAS_UI_DEPS=/Users/wangyl/.cache/gmas-ui-deps python3 -m pytest -q tests/test_m4_ledger.py tests/test_m5_drill.py tests/test_cutover.py
```

---

## 5. Secrets、CI/CD 与冻结归档

### 5.1 5 个 GitHub Secrets 与 `gz:` 压缩

`engines/cloud_inputs.py` 统一管理并附带 SHA-256 一致性摘要（`GMAS_INPUT_DIGEST` 最后写入）：

- `TRADES_B64`、`FUND_RECORDS_B64`、`MODEL_STATE_B64`、`GMAS_V131_ARCHIVE_B64`、`GMAS_INPUT_DIGEST`
- 解码端同时兼容旧 `plain base64` 与新 `gz:<base64>`（限制解压 ≤ 5 MiB、拒绝尾随垃圾与非法 base64）。
- 编码端统一输出紧凑 JSON；默认 `auto` 模式下超过 32 KiB 自动启用 gzip，也可设 `GMAS_SECRET_CODEC=gz` 显式压缩（实测 `TRADES_B64` 可从 23 KB 压至约 2.1 KB），硬上限仍为 48 KiB。

### 5.2 线上自动更新（`.github/workflows/compute.yml`）

- 使用 `actions/checkout@v7`、`actions/setup-python@v7`（Node.js 24，无弃用告警），`python-version: '3.11'`，`timeout-minutes: 10`。
- `compute.py --cloud` 先执行公司行为同步与全部公开端点计算，再经 `engines/public_gate.py` 校验完整性与白名单，最后提交 `data/computed/`（`[skip ci]`）。
- **瞬时重试与脱敏报错**：外部行情或网络瞬时异常自动重试 1 次（每次拷贝全新 `env`）；最终失败时仅通过封闭白名单打印 `BATCH_REJECTED:<code>`（如 `market_incomplete:partial:QQQ,^MOVE`），Workflow 用纯 bash 正则拦截一切非白名单 stderr。

### 5.3 冻结 `v1.3.1` 历史归档

- 预演校验（全程隔离临时缓存，**不写 `data/` 任何文件**）：`python3 scripts/freeze_v131_archive.py --dry-run`
- 正式落盘（美东 `2027-01-03 00:00` 起解锁）：`python3 scripts/freeze_v131_archive.py` → `GMAS_SECRET_CODEC=gz ./sync-secrets.sh`
- 自 `2027-01-04` 起，未完成冻结会被 `sync-secrets.sh` 与 CI `--cloud` 主动拒绝。

---

## 6. 运维与安全规则

- **yfinance 并发安全**：所有历史/实时行情拉取必须经 `_YFIN_HISTORY_FETCH_LOCK` 互斥并逐标的串行拉取，禁止批量 `yf.download(["A","B"])`，避免多线程共享字典导致标的串台。
- **价格缓存失效**：`data/price_cache.json` 按交易日失效；修改缓存结构时递增 `server.py` 的 `_CACHE_VERSION`（当前为 `10`）。
- **本地静态路由**：前端直读 `./data/backtest/*.json` 依赖 `server.py` 显式注册的 `send_from_directory` 路由（防止 `..` 路径遍历）。
- **本地备份**：定期复制 `data/trades.json`、`data/fund_records.json`、`data/model_state.json`、`data/signal_history.json` 到受保护私有目录；Secrets 同步也提供了一份异地备份。
- **环境依赖提示**：`requirements.txt` 锁定 `pandas>=2.0.0,<3.0` 以兼容 `exchange-calendars==4.5.6`。
