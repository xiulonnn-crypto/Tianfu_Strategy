# 天府 v2.0 GMAS · 美股交易助手

个人与家庭美股投资管理工具：在本地记录真实交易与出入金，查看收益率、资产配置、月末策略信号与历史复盘；线上 GitHub Pages 自动展示脱敏后的只读版本（保留成交价，隐藏金额、股数与佣金）。

> **第一次用？** 点开页面左上角 **「天府计划 2.0 GMAS」** 即可看到策略一句话简介与 4 个档位说明。  
> **文档导航**：[CLAUDE.md](CLAUDE.md) 协作规则 · [ARCHITECTURE.md](ARCHITECTURE.md) 系统结构 · [DESIGN.md](DESIGN.md) 页面设计 · [TECHNICAL.md](TECHNICAL.md) 接口与运维

---

## 日常怎么用（3 步）

1. **本地启动并录入**  
   双击 `启动天府助手.command`，或在项目目录运行 `./run.sh`（端口固定 `1001`），打开 <http://localhost:1001>。录入新交易/出入金后，可点「同步分红/拆股」补齐公司行为。
2. **同步到线上 Pages**  
   - **有代码改动**：先 `git pull --ff-only origin main`，再提交并 `git push origin main`（会自动运行公开数据门禁 + 同步 5 个 GitHub Secrets）。
   - **只录了数据**：运行 `./sync-secrets.sh`（加 `GMAS_SECRET_CODEC=gz` 可保持极小压缩体积），然后等待定时任务，或执行 `gh workflow run compute.yml`。
3. **打开线上页面查看**  
   访问 `https://xiulonnn-crypto.github.io/Tianfu_Strategy/`，页面自动处于只读脱敏模式。

---

## 常用目录速查

| 路径 | 用途（一句话） |
|---|---|
| `server.py` | 本地后端服务（端口 `1001`），读写账本并提供 API |
| `engines/` | 核心模块（收益、GMAS 策略引擎、脱敏门禁、Secrets 压缩、归档等，共 14 个） |
| `index.html` | 唯一前端页面（含策略简介、口径说明等弹窗） |
| `js/common.js`、`js/tabs/*.js` | 前端源码；改完运行 `python3 scripts/concat_js_modules.py` 生成 `js/main.js` |
| `preview/index.html` | 独立离线模拟演示页（合成数据，与主站隔离） |
| `compute.py` | 生成脱敏静态 JSON 到 `data/computed/`（共 50 个文件） |
| `scripts/freeze_v131_archive.py` | 冻结 `v1.3.1` 历史归档（`--dry-run` 只读校验，不改 `data/`） |
| `sync-secrets.sh` | 把本地原始数据安全上传到 5 个 GitHub Secrets |
| `data/` | 原始账本（已忽略不提交）、`computed/` 公开结果、`backtest/` 回测数据 |

---

## 重要时间节点（GMAS 切换）

- **平时**：月末最后一个美股交易日收盘后定档；月中看到的档位只是「预计值」。
- **`2027-01-03 13:00`（北京，`00:00 EST`）起**：运行 `python3 scripts/freeze_v131_archive.py` 冻结 `data/gmas_v131_archive.json`，再执行 `GMAS_SECRET_CODEC=gz ./sync-secrets.sh`。
- **`2027-01-04` 起**：若尚未完成上述冻结，同步脚本与线上 CI 会主动拦截，避免旧版归档被覆盖。

---

## 常用命令与环境

- **推荐 Python 3.11**（GitHub Actions 使用 3.11；macOS 自带 3.9.6 也能跑通测试，可选 `uv` 管理的 3.12）。注意 `pandas>=2.0.0,<3.0` 约束，用于兼容 `exchange-calendars==4.5.6`。
- **Mac 启动**：双击 `启动天府助手.command`，或执行 `python3 server.py`（停止按 `Ctrl+C`）。
- **改前端 JS 后重新打包**：`python3 scripts/concat_js_modules.py`
- **跑测试**：`python3 -m pytest -q`（包含浏览器用例时加 `GMAS_UI_DEPS=/Users/wangyl/.cache/gmas-ui-deps`）
- **核心门禁速检**：`python3 -m pytest -q tests/test_cloud_sensitive.py tests/test_public_gate.py tests/test_m5_cloud.py tests/test_pre_cutover_launch.py`
- **Mac 报错 `xcrun: error: invalid active developer path`**：终端运行 `xcode-select --install` 即可。
