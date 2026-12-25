# GMAS-M4 · L3 TARGETED · 本地隔离 PASS
授权来自当轮，沿用 M3 规则和技能。main 2004c6a + M3 未提交现场，禁止 Git 写入，不能用干净 worktree 替代。共享 checkout 分文件隔离，单主控集成、生成 main.js 与最终回归。仅合成数据，开发子任务不启动服务，使用独立临时目录。
1. ledger 负责 008，server.py、history.js、tests/test_m4_ledger.py 和 index.html 交易区。
2. returns 负责 009，engines/account_nav.py、returns.js、tests/test_m4_nav.py，动态插入控件。
3. reviewfeatures 负责 010/014/015/016，engines/m4_review.py、review.js、tests/test_m4_review.py。
4. 主控负责路由、公开投影、1001、其余集成、浏览器和文档。冻结后独立验收只读。

交易表单实际在 review.js，ledger 仅维护该文件交易函数，reviewfeatures 维护复盘函数。主控维护 index.html 的复盘及收益区。

## 范围与复现

固定全局 3734cfc9、技能 59f46e5a（开发 1.5.2、审查 1.2.2）与已安装入口 cmp 一致。远端 d589c598 只读核验。本轮用户授权隔离开发和验收，另确认短暂停止及恢复服务。原开发会话额度中断，按上表分工由 ledger2、nav2、features2 接续。账本与收益影响资金判断，归档与投影涉及隐私，按 L3 执行。

|需求|证据|
|---|---|
|008|test_m4_ledger，含 390px Chrome 多行粘贴和过滤后编辑、公司行为与费用|
|009|test_m4_nav，合成跨界成交、现金流、日收益与期初锚，旧无入金样例不能建立账户期初|
|010|test_m4_review、test_m4_nav，冻结与推导、别名、边界锁、嵌套投影|
|014|test_m4_review、test_m4_browser，静态五文件、两组现金流及三档旧回测|
|015、016|test_m4_review、test_m4_browser，执行依据缺失、费用归因、同步路径与逐日复合|

命令使用 M3 报告同一 Chrome、Python 与离线依赖。开发及独立审查分别使用 gmaspw、gmasreview 截图目录。先运行 python3 scripts/concat_js_modules.py，再核对指纹。浏览器使用拦截请求与 Flask 合成源，非实盘行情。

```sh
cat .gitignore .github/workflows/compute.yml requirements.txt server.py compute.py engines/*.py index.html js/*.js js/tabs/*.js scripts/{check_gmas_service,concat_js_modules}.py tests/*.py data/backtest/*.json docs/initiatives/UPG*/{CHANGE_SPEC,STRATEGY_SPEC,TECHNICAL_DESIGN}.md | shasum -a256
PYTHONPATH=/private/tmp/gmaspw GMAS_UI_DEPS=/private/tmp/gmaspw GMAS_LAB=../trading-calculate python3 -m pytest -q --tb=short tests/test_gmas*.py tests/test_m4*.py tests/test_cloud_sensitive.py tests/test_data_version.py tests/test_backtest_static_route.py tests/test_phase3_features.py::test_sanitize_signal_history_strips_actual_keeps_signal tests/test_composite_benchmark.py tests/test_position_timeline.py tests/test_corp_actions.py tests/test_risk_metrics.py tests/test_compute_workflow_cron.py
```

## 服务与归档

初始沙盒 EPERM，沙盒外 macOS 指定地址低端口 EACCES。使用 IP_BOUND_IF 将 Darwin 监听限定 lo0 后绑定 1001，关闭调试与自动重载，行情按需加载。首次单独 HTTP 验证通过。集成复测遇到用户启动的同项目进程占用，经确认停止 2855，运行 python3 scripts/check_gmas_service.py，临时副本通过真实 python3 server.py 启动，版本 schema 2、纯现金 12345 占比 100%，两个 GET 均 200。随后恢复项目服务 PID 3792，未对真实账本发起测试。复跑前需确保端口空闲。

私有 data/gmas_v131_archive.json 由后续经授权的切换提供，结构见 test_frozen_archive。构建支持可选 GMAS_V131_ARCHIVE_B64，未设置或同步任何 Secret。缺源按已有历史推导，缺证据保留未知。上线前仍需独立核对冻结原件、真实行情、Actions、Pages、真机与回滚。回退按 MIGRATION_ROLLBACK.md，保留新成交，不覆盖真实数据。未进行 M5 或发布。

## 验收记录

初审 858182ae，开发 /root 及独立 /root/m4audit 均 142 passed、2 failed，退出 1，分别用时 152.18 和 232.04 秒。M3 Chrome 云端夹具错误地把 gmas-review-all.json 当成无参数路径，改为查真实静态路由表。独立审查另复现两项 P1，旧 BRK-B 与 BRK.B 跨期卖出被判超卖，以及交错出入金唯一 MWRR 被拒。前后指纹一致。临时原始日志 /private/tmp/m4-dev.log、/private/tmp/m4audit.log。

复验 817cc465，差异仅 server.py、engines/account_nav.py、tests/test_m4_nav.py、tests/test_gmas_m3.py。持仓、单资产与收益使用只读估值副本，原成交及证据不改写。交错流对正增长因子和倒数分区，逐区核单调性，无法证明或有多根时返回未知。四日流 −100、99、−100、99 得 −2.9701%，三正根样例返回未知。临时副本 10 项通过。最终服务隔离验证于 11:11 HKT 重跑，版本及纯现金检查再次通过，恢复 PID 4483。

未执行全仓旧接口套件。test_returns_chart_mwrr.py 旧样例没有外部入金，比较旧证券和旧定投，不能作为账户期初。M4 以合成资金及跨期成交验算。保留本机 urllib3 与 LibreSSL 兼容性警告。迁移前还需核对历史账本期初资金完整性，未验证真实数据。

## 最终结论

817cc465 前后核对一致。开发 /root 146 passed，182.03 秒，退出 0，日志 /private/tmp/m4-dev2.log。独立 /root/m4audit L3 Release Review TARGETED 本地隔离 PASS。复验使用上述命令，将 tests/test_gmas*.py 替换为 tests/test_gmas_m2.py tests/test_gmas_m3.py，保留 tests/test_m4*.py 等其余项，GMAS_UI_DEPS=/private/tmp/gmasreview。134 passed，169.78 秒，退出 0，复用 R1 同角色不受影响的 M1 12 项，覆盖 146 项。日志 /private/tmp/m4audit2.log。git diff --check 通过。目检 M3 八张及 [M4 24 张截图](screenshots/)（m4 前缀）。端口实测由主控执行，独立验收不含真实服务。

消耗来源为本机时钟、测试日志及子会话遥测。首轮 ledger、returns、reviewfeatures 中断，耗时与消耗 UNKNOWN。接续 ledger2 2.04 分钟、净 27069、缓存 1226390；nav2、features2 各约 3 分钟 ESTIMATED；审查 R1/R2 约 4.5/3.5 分钟 ESTIMATED。主控两段活跃约 22 分钟 ESTIMATED，排除额度中断等待，角色时间重叠。其余 Token、缓存及人工时间 UNKNOWN。无硬预算。
