# GMAS-M2 · V1.4 数据与资金约束

2026-12-24 HKT · L3 · Release Review · TARGETED。用户本轮批准本地开发、隔离验证与独立验收。沿用全局 3734cfc9、技能 59f46e5a 的开发 1.5.2 和审查 1.2.2。基线 2004c6a3617856c89f556bda9f51fbce4e55dd8c，远端 main 只读核验 d589c5985a86c7dface007a2e1239118a3491ba6。未合并，未提交、推送、发布或运行真实账户计算。

## 接口与证据

| AC | 实现及验收断言 |
|---|---|
| 003 | engines/gmas_live.py 独立日线缓存和指标缓存，19 个去重代码，共用 Yahoo 锁，单代码回退。隔离 Feed 验证并发、冷热、过期、错币种、错标的、异常价格、缺复权列及修订重拉。损坏或缺项阻止定档，MOVE 旧空洞不删 QQQ 交易日。 |
| 004 | engines/gmas_history.py 以 XNYS 市场日历切分，纽约时间跨年、夏令时、提前收盘、错过定时后补录、重复确认、显式修订及 FOMC 模拟顺延。只维护每月一个当前版本，旧版本保留。 |
| 005 | engines/gmas_orders.py 复用 M1 decide。保留 T 收盘与最新漂移，现金只在分母。验证 7.999%、8%、12%、换挡、风险清零及自然超配。 |
| 006 | 已入账资金按唯一引用计算剩余，重复、歧义、超额阻断。模拟新增只入分母一次，正缺口降序、同缺口固定顺序，零目标不买，余额不足保留。 |
| 007 | 负余额、遗留证券、未完成对账、挂单、错版及收盘后阻断。先卖再重算，卖款不预支。按费率及缓冲限额、碎股单列。成交仅关联已录索引，重复确认幂等，分笔累计不超过原单。 |
| 011 | engines/gmas_routes.py、gmas_public.py、compute.py 和 js/common.js 共用契约。系统 JavaScriptCore 执行生成的映射函数，覆盖全部静态组合和五个证券，检查路径拒绝。合成标记、伪日期、无效权重、未知文件、残留文件和部分失败回归。 |

本地接口前缀为 /api/gmas/。GET signals 在调用时自动检查最近已收盘的月末，signal-history 返回月度记录，settings 返回版本和入金引用，rebalance 返回对账版本及符合条件的建议。POST market/refresh 只更新行情，month-end/confirm 校验月份、快照与修订号，修订另传 revise=true。settings/update 采用 revision 乐观并发，reconciliation 包含 ledger_version、available、pending。对账仅当天且账本不变时有效。rebalance/preview 支持 none、posted、simulated，模拟不发正式单。execution/update 以 batch_id、status、trade_refs 关联本地已录成交，不向券商发单。

正式单仅在执行日收盘前且行情 ready 时生成。盘中日线为 provisional，不能据此新出正式单。默认整股，费率单边 5bp，买入价格缓冲 20bp 是本轮保守估算，未接券商报价或实时结算。先按账本现金上限再按人工核对的可用现金限额计算。报价刷新、超过 10 分钟、配置或账本变化后须复核。挂单状态和资金可用性依赖人工确认。FOMC 默认日期取自[美联储会议日历](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm)，录入 2026 至 2028 年 1 月已公布日期，后续需维护。顺延测试使用合成决议日。

## 隔离运行

Python 3.9.6，exchange-calendars 4.5.6。系统用户级 Python 安装交易日历及依赖，项目 requirements 同步。原 Flask 1001 进程归属本项目，父进程 43844，Werkzeug 自动重启后子进程 88549，实服务仅只读 GET /api/version，返回 gmas=true、schema_version=2。测试使用 Flask test client，测试根目录替换为临时文件，行情与时钟注入。没有调用实服务的账户端点。保持真实 data/computed 原样。

```sh
python3 scripts/concat_js_modules.py
cat .gitignore requirements.txt server.py compute.py engines/*.py js/common.js js/main.js tests/test_gmas_m2.py | shasum -a256
GMAS_LAB=../trading-calculate python3 -m pytest -q tests/test_gmas*.py tests/test_cloud_sensitive.py tests/test_data_version.py tests/test_backtest_static_route.py tests/test_phase3_features.py::test_sanitize_signal_history_strips_actual_keeps_signal tests/test_composite_benchmark.py tests/test_position_timeline.py tests/test_corp_actions.py tests/test_risk_metrics.py tests/test_compute_workflow_cron.py --tb=short
git diff --check
```

开发侧首轮 100 项通过。独立审查 /root/m2review 对 096a6595 的适用回归 100 项通过，额外反例发现公开字段过宽、旧报价与分次成交校验问题、收盘后执行窗口未关闭，初审 FAIL。修订后指纹 770664258d093ee92a1cd7f2e0d096bf90ccd06efd7983e8a1ad5fb269e0ad92，开发侧 108 项通过，15.83 秒，退出 0。urllib3 提示系统 Python 使用 LibreSSL，未以离线结果推断真实外网可用。另一次只替换外部行情、公司行为和利率等输入，使用实际 Flask 路由及 compute.main，在隔离目录生成 47 个文件，合成交易与模型状态前后相同。临时输出随测试清理。

## 独立验收结论

**PASS（M2 本地隔离范围）**。/root/m2review 增量独立复验，候选 77066425 执行前后指纹一致。完整适用回归 108 passed，78.89 秒，退出码 0，git diff --check 通过。额外独立验证拒绝伪日期、空结构和异常权重，收盘后阻断出单，行情刷新或满 600 秒拒绝旧批次。两笔各 100 的分次成交对 150 的关联余额合计只扣 150，未重复分配。初审问题全部关闭。

## 边界

M2 验收限本地 API、资金约束、离线行情和公开投影。M3 页面尚未接入。M4 跨期账户收益、归档、策略复盘、压力测试在无对应数据时返回 unavailable，不将全期数据冒充子时期。尚未执行全仓依赖私人数据的测试、真实 Yahoo 连通性、真实 CI、Pages、Secrets、迁移、上线或回滚。M5 再核供应方历史、同步、发布冲突及回滚。未做生产就绪声明。
