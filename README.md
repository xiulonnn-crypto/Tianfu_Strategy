# 美股交易助手

根据交易历史与 Yahoo Finance 股价计算真实收益，模型信号展示下次定投与投弹预估。

## 一键运行（推荐）

先进入项目目录（按你实际路径二选一）：
```bash
cd ~/Documents/Cursor/us-stock-trading-assistant
# 或
cd /Users/soul/Documents/Cursor/us-stock-trading-assistant
```

- **Mac / Linux**：终端执行 `./run.sh` 或 `python3 run.py`（Mac 通常用 `python3`）
- **macOS 双击**：可运行 `启动天府助手.command`
- **Windows**：当前仓库未提交 `run.bat`，请在终端执行 `python run.py` 或 `python3 run.py`

会自动安装依赖、启动服务并打开浏览器访问 http://localhost:1001 。

## Python 版本

- 推荐使用 **Python 3.11**（GitHub Actions 预计算环境使用 3.11，Workflow 使用 `actions/checkout@v7` 与 `actions/setup-python@v7` / Node.js 24）。
- 本地仍以 `python3` / `pip3` 为准（macOS 系统自带 Python 3.9.6 可通过常规测试，可选 `uv` 管理的 Python 3.12）；注意 `pandas>=2.0.0,<3.0` 约束以兼容 `exchange-calendars==4.5.6`。

## 手动运行

```bash
pip3 install -r requirements.txt
python3 server.py
```

然后在浏览器打开 http://localhost:1001 。

## 文件夹说明

| 文件/夹       | 说明 |
|---------------|------|
| `run.py`      | 一键运行脚本（安装依赖 + 启动 + 打开浏览器） |
| `run.sh`      | Mac/Linux 启动脚本 |
| `启动天府助手.command` | macOS 双击启动脚本 |
| `server.py`   | 后端服务 |
| `index.html` | 前端页面，实际加载 `js/main.js` |
| `js/common.js`、`js/tabs/*.js` | 前端源模块 |
| `js/main.js` | 前端拼接产物；修改源模块后运行 `python3 scripts/concat_js_modules.py`（同时更新 `preview/index.html`） |
| `compute.py` | 预计算脚本，生成脱敏静态数据到 `data/computed/`（`--cloud` 支持瞬时重试与脱敏 `BATCH_REJECTED:<code>` 错误码） |
| `scripts/freeze_v131_archive.py` | 方案 1A `v1.3.1` 冻结归档生成与校验脚本（`--dry-run` 隔离缓存，不修改 `data/`） |
| `sync-secrets.sh` | 通过 `engines/cloud_inputs.py` 同步 5 个 GitHub Secrets（兼容 plain 与 `gz:` 自动压缩） |
| `data/`       | 原始敏感数据、冻结归档、脱敏静态数据和历史回测 JSON |
| `requirements.txt` | Python 依赖 |

停止服务：在运行窗口按 **Ctrl+C**（或关闭运行窗口）。

## 云端静态数据刷新

GitHub Pages 使用 `data/computed/*.json`，本地原始数据与 `data/gmas_v131_archive.json` 不会提交到仓库。CI 从 5 个 GitHub Secrets 还原一致批次：`TRADES_B64`、`FUND_RECORDS_B64`、`MODEL_STATE_B64`、`GMAS_V131_ARCHIVE_B64` 与一致性摘要 `GMAS_INPUT_DIGEST`（`engines/cloud_inputs.py` 兼容 `plain` 与 `gz:`，单个 Secret 超过 32 KiB 自动启用 gzip 压缩，也可设 `GMAS_SECRET_CODEC=gz` 显式压缩，硬上限 48 KiB）。

- 纯录入本地数据后同步线上：`./sync-secrets.sh`，随后等待定时任务或执行 `gh workflow run compute.yml`。
- 自 `2027-01-04` 起须先运行 `python3 scripts/freeze_v131_archive.py`（美东 `2027-01-03` 起允许正式写入 `data/gmas_v131_archive.json`；`--dry-run` 可提前只读校验），否则同步与 CI `--cloud` 均会拒绝运行。
- 本地手动重算校验：

```bash
python3 compute.py
pytest tests/test_cloud_sensitive.py tests/test_public_gate.py
```

`compute.py` 会先同步 Yahoo 分红/拆股，再调用 Flask test client 生成所有 GET 端点对应的脱敏 JSON。若 `server.py` 有改动，按项目约定需重启本地服务。

---

## Mac 报错 `xcrun: error: invalid active developer path`

说明本机 **Xcode 命令行工具**未安装或损坏。在终端执行：

```bash
xcode-select --install
```

按提示完成安装后，重新打开终端再运行 `python3 run.py`。若已用 Homebrew 安装 Python，可改用：

```bash
/opt/homebrew/bin/python3 run.py
```
