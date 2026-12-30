# CLAUDE.md — 天府 v2.0 GMAS 开发说明

个人与家庭美股投资管理工具：Flask 后端 + 原生 JS 前端，无数据库、无前端构建链。  
支持 **本地全功能（`localhost:1001`）** 与 **GitHub Pages 只读脱敏（`github.io`）** 双模式。

> 快速上手看 [README.md](README.md) · AI 硬约定看 [AGENTS.md](AGENTS.md) · 结构看 [ARCHITECTURE.md](ARCHITECTURE.md) · 样式看 [DESIGN.md](DESIGN.md) · 接口与运维看 [TECHNICAL.md](TECHNICAL.md)

---

## 项目现状（一眼看懂）

- **后端**：`server.py`（约 4,600 行）+ `engines/`（14 个模块，承载 GMAS 策略、账本净值、脱敏门禁、Secrets 压缩与归档）
- **前端**：`index.html`（方案 A 冷石板中性底 + 可选夜间模式）+ `js/common.js` + `js/tabs/*.js` → 拼接生成 `js/main.js`
- **策略**：天府 v2.0 GMAS（五资产：`QLD / QQQM / BRK.B / IAU / BOXX`，月末定档、8% 总漂移死区、零融资）；`2027-01-04` 之前的数据归入 `v1.3.1` 历史归档
- **基准**：主收益对比统一为 `QQQ`；GMAS 时期无风险利率用 `IRX`，全账本/旧时期用 `DGS1`
- **测试**：`tests/` 共 37 个 pytest 测试文件（无 `requirements-dev.txt`，按需装 `pytest`；浏览器用例用 `GMAS_UI_DEPS`）

---

## 红线（不要做）

- 不要提交 `data/trades.json`、`data/fund_records.json`、`data/model_state.json`、`data/gmas_*.json*`
- 不要使用 `PUT` / `DELETE`（统一用 `POST` + `/update` 或 `/delete`）
- 不要批量 `yf.download(["A", "B"])`（必须逐标的拉取并持 `_YFIN_HISTORY_FETCH_LOCK`）
- 不要修改端口（固定 **1001**）
- 不要引入 Node.js / npm / webpack / vite 等前端构建工具
- 不要删除 `/api/version`（前端依赖它探测模式与版本）
- 不要在测试中读写真实 `data/*.json`（用 `tmp_path` 隔离）
- 不要对历史无 `id` 记录批量重编号或改写

---

## 必做约定

- 改 `server.py` 后重启本地 `1001` 服务。
- 改 `js/common.js` 或 `js/tabs/*.js` 后运行 `python3 scripts/concat_js_modules.py`（同步更新 `js/main.js` 和 `preview/index.html`）。
- 改 `index.html` 页面壳时（例如左上角 `#modalStrategyIntro` 策略简介弹窗），确认本地与 `github.io` 云端模式均正常显示且不破坏只读脱敏。
- 新增 GET 端点或字段时，同步更新 `engines/gmas_routes.py` 与 `engines/gmas_public.py` 白名单脱敏，并跑 `public_gate`。
- 新建交易（含分红/拆股同步）和出入金自动生成 `t_*` / `f_*` 稳定 `id`；更新时保留原 `id`，公开输出必须剥离 `id`。
- 改价格缓存结构时递增 `server.py` 中的 `_CACHE_VERSION`。
- 所有改动仅在 `us-stock-trading-assistant/` 子目录内进行。

---

## 常用命令

```bash
cd ~/Documents/Cursor/us-stock-trading-assistant

# 安装依赖 / 启动本地服务
pip3 install -r requirements.txt
python3 server.py                    # 或双击 启动天府助手.command

# 改完 js/common.js 或 js/tabs/*.js 后重新合并
python3 scripts/concat_js_modules.py

# 跑全部测试（含浏览器用例时带上 GMAS_UI_DEPS）
GMAS_UI_DEPS=/Users/wangyl/.cache/gmas-ui-deps python3 -m pytest -q

# 云端脱敏与门禁速检
python3 -m pytest -q tests/test_cloud_sensitive.py tests/test_public_gate.py tests/test_m5_cloud.py tests/test_pre_cutover_launch.py

# 冻结归档只读预演（不修改 data/ 任何文件）
python3 scripts/freeze_v131_archive.py --dry-run

# 纯录数据后同步 Secrets 到线上（推荐开启 gz 压缩）
GMAS_SECRET_CODEC=gz ./sync-secrets.sh
gh workflow run compute.yml
```

---

## CI 与云端部署（简化流程）

1. **推送代码**：`git push main` → `.githooks/pre-push` 依次校验 `public_gate --push`、更新 `CHANGELOG.md`（若 `[Unreleased]` 有内容）、同步 5 个 Secrets。
2. **线上计算**：`.github/workflows/compute.yml`（Node.js 24 actions、`timeout-minutes: 10`）从 Secrets 还原账本 → 运行 `compute.py --cloud`（支持 `plain` 与 `gz:`、瞬时故障自动重试 1 次、失败仅打印脱敏 `BATCH_REJECTED:<code>`）→ 过 `public_gate --index` → 提交 `data/computed/*.json`（`[skip ci]`）。
3. **Pages 展示**：`github.io` 域名自动进入只读脱敏模式（保留 `price`，隐藏金额、`shares`、`commission`、`avg_cost` 与 `id`）。

---

## 命名与编码速记

- **Python**：`snake_case` 函数/变量、`UPPER_SNAKE_CASE` 常量；JSON 读写优先用 `load_json` / `save_json`（GMAS 私有文件用原子 `write`）。
- **前端 JS**：`camelCase` 变量、`__camelCase` 私有全局、`--tf-*` CSS 变量、`.tf-num` 金融数字等宽右对齐；图表重绘前先 `destroy()`。
- **测试命名**：新增 pytest 放 `tests/test_<主题>.py`，全部离线 Mock、与真实 `data/` 隔离。
