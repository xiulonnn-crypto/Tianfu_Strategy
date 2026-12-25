# GMAS-M3 · V1.4 核心前端

2026-12-24 HKT。用户授权本地隔离开发及独立验收，沿用全局 3734cfc9、技能 59f46e5a（开发 1.5.2、审查 1.2.2），与安装文件逐一比对 SHA-256 一致。L3 Release Review，TARGETED，涉及调仓建议和隐私。基线 2004c6a3617856c89f556bda9f51fbce4e55dd8c，远端 d589c5985a86c7dface007a2e1239118a3491ba6，只读核验。包含 M1、M2 本地未提交依赖。

| 验收项 | 变更与验证 |
|---|---|
| 012 | index.html、js/tabs/signals.js、history.js、review.js。五页按需加载，信号区按正式定档、监控、目标与资金步骤展示。Chrome 深链、切页、返回、展开趋势、空态、失败重试、模拟、核对、买卖顺序、卖后重算与已执行状态。 |
| 013 | js/tabs/allocation.js。实际配置与 signal-history 最新正式权重对照。合成 BOXX 45%、现金 55%，目标 40/20/22/18/0，五项绝对偏离和 145%，现金只进分母。验证双图、零持仓、BOXX 分析请求和现金无入口。 |
| 011 | js/common.js、生成物 js/main.js。静态映射与脱敏由 M2 和 cloud_sensitive 回归，浏览器检查只读请求、交易单价、敏感列、DOM 和本地缓存。新双图无金额悬浮和复制功能。 |

## 复现

使用 Python Playwright、已安装的 Google Chrome 和临时目录中的项目 CDN 脚本 tail.js、chart.js（分别为 index.html 中 Tailwind 和 Chart.js）。临时依赖不进入产品。浏览器全部请求由 tests/test_gmas_m3.py 拦截，GMAS 经 Flask test_client 使用临时账本、合成行情及固定时钟，Pages 使用真实 sanitize 投影。纯现金通过真实 /api/allocation，其他配置/交易等非 GMAS 接口及部分异常状态使用测试响应，归因只验证入口。390×880 和 1366×880 均为浏览器视口，未测手机真机。截图在同目录 screenshots/ 下。

```sh
python3 scripts/concat_js_modules.py
cat .gitignore requirements.txt server.py compute.py engines/*.py index.html js/*.js js/tabs/*.js scripts/concat_js_modules.py tests/test_gmas*.py tests/test_cloud_sensitive.py docs/initiatives/UPG*/{CHANGE_SPEC,STRATEGY_SPEC,TECHNICAL_DESIGN}.md | shasum -a256
PYTHONPATH=/private/tmp/gmaspw GMAS_UI_DEPS=/private/tmp/gmaspw GMAS_LAB=../trading-calculate python3 -m pytest -q --tb=short tests/test_gmas*.py tests/test_cloud_sensitive.py tests/test_data_version.py tests/test_backtest_static_route.py tests/test_phase3_features.py::test_sanitize_signal_history_strips_actual_keeps_signal tests/test_composite_benchmark.py tests/test_position_timeline.py tests/test_corp_actions.py tests/test_risk_metrics.py tests/test_compute_workflow_cron.py
```

候选 45821a111aaff161c9f6de3b43f347fb568dd7ac623cfd5abd0db04f021103ad。视觉预检时修正合成比例精度和 CDN 路由匹配，修正状态栏日期及导航重复加载。server.py 仅修正无证券时的配置响应，未改 compute.py 或交易数据。无真实服务请求、真实 Yahoo、线上 CI、Pages 发布、迁移或回滚。归档内容、跨期账本及成交批次录入归 M4。发布前仍需按 MIGRATION_ROLLBACK.md 核对完整快照、历史兼容和回退路径，避免直接回退到旧投弹逻辑。保留 LibreSSL 警告。

## 初审与修复

候选 f4699446 开发回归 112 passed。独立初审 /root/m3review FAIL，111 passed、1 项本地 390px 等待趋势卡片稳定超时。保留全部断言，等待上限从 4 秒调至 15 秒。

- P1 GMAS-013。原 server.py 无证券时返回空数组，页面要求 rows，已入金的纯现金账户加载失败。改为从隔离账本计算余额并返回同构对象。测试切换数据版本并重新进入配置深链，验证两个模式纯现金为 100%，总漂移 100%。配置归并 BRK-B 和 BRK.B，避免别名行被忽略。
- P1 GMAS-012。缺少 ^MOVE 时原页面仅报数据不全。补充本地缺项与原因码，云端不扩展投影。
- P1 GMAS-012。原清单显示固定 60 秒，报价已用 599 秒时可能超出 600 秒有效期。改取显示上限和剩余有效期的较小值，未来或过期时间不可执行。浏览器推进 601 秒并重新进入，检查清单消失且禁止执行。
- 新增纯现金验证曾使用同一静态版本命中原缓存，改用新版本重新加载。静态请求统一等待版本探测完成，防止并发请求混用新旧版本。

端口检查未发现项目服务进程。隔离副本启动后首次连接被拒，改为绑定就绪后检查时 127.0.0.1:1001 返回 Permission denied。未更换端口或提高系统权限，实服务启动与版本回读 BLOCKED。Flask test_client 联调与实际监听分开判定。

## 最终结果

45821a11 开发 /root 完整 112 passed，退出 0，60.68 秒。独立 /root/m3review R2 L3 Release Review TARGETED 本地隔离 PASS。复验使用独立 GMAS_UI_DEPS=/private/tmp/gmasreview，前 40 项通过后 Chrome 异常关闭，Playwright 残留等待，中断退出 2。同指纹将上述命令 tests/test_gmas*.py 替换为 tests/test_gmas_m3.py -o faulthandler_timeout=50，剩余 72 项全过，退出 0，88.98 秒。两侧均核八张截图，源模块与合并文件一致，git diff --check 通过。独立验收累计 112 项，未将首轮中断记为完整成功。实服务门禁仍阻塞。

执行记录见 HANDOFF.md。缓存消耗主要来自重复加载规则、代码、浏览器调试与审查上下文。独立两侧回归和缺陷复验必要，后续可减少重复长输出及截图预览尺寸。
