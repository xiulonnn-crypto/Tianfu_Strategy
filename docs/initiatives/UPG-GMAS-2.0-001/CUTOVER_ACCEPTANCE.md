# GMAS V2.0 切换前本地验收 · 2026-12-25

> **后续状态补注（2026-12-30，不改动下述 2026-12-25 历史验收记录）**：本地 `data/trades.json` 经去重后为 **101 笔**（另含线上 CI 自动同步的 `2026-12-21 QQQM` 分红 1 笔，线上共 102 笔）；当前 `gmas_orders.ledger` 与 `server.compute_pure_cash_position` 均返回正现金且无负持仓事件，但 `M7-11` 券商原始流水对账仍待确认，正式执行前须完成真实可用现金核验与 `2027-01-03` 归档冻结。

UPG-GMAS-2.0-001 · V1.4 · L3。基线为本地 main 2004c6a 加用户授权的工作树，含未跟踪文件。未拉取或合并远端。沿用 [需求](CHANGE_SPEC.md)、[策略](STRATEGY_SPEC.md)、[技术设计](TECHNICAL_DESIGN.md) 和 [验收清单](ACCEPTANCE_CHECKLIST.md)。本轮授权仅及本地研发、隔离真实副本和合成测试、独立验收、文档留存。

**本地已测范围通过。正式切换仍有阻塞。生产发布未获批准。** 不以模拟结果替代实际定档、资金核验或实盘成交。GMAS-M7-11 保持暂停。真实服务未启动，未提交、推送、同步 Secrets 或发布。

## 变更和复验范围

- server.py 新增 GMAS_READ_ONLY=1 验收开关。只读页注入模式，拒绝非读取请求和异常来源，响应不缓存。正常入口保留编辑能力。交易和资金文件读取增加结构校验，异常文件不按空账本覆盖。疑似重复新增返回 409，用户核实不同流水后才可按当前记录数确认，批量新增整组检查。该确认只防常见重复提交，不是券商唯一成交编号。
- engines/account_nav.py、engines/m4_review.py 以美东时钟区分实盘未开始、等待正式定档、异常状态。账户先做有效性检查。经成交证据及已用入金验证的补仓显示为增量补缺。
- engines/gmas_api.py、engines/gmas_history.py、engines/gmas_orders.py 在只读验收时禁止自动正式定档与生成执行批次，仍可在隔离副本更新行情缓存。按冻结指标调用原策略核对正式权重，检查历史超卖，负余额阻止执行。脱敏历史仅恢复过去月份的公开信息，缺少私有价格、执行凭据的投影不能用于下单。策略参数、核心收益算法、2027-01-04 分界日和 v1.3.1 归档未改。
- js/common.js、js/tabs/{returns,allocation,history,signals,review}.js 及生成的 js/main.js、preview/index.html 更新状态、只读控件、异常和重复提交提示。tests/test_cutover.py 新增回归。根 index.html 与 compute.py 保留原工作树内容。
- 证据为本报告、[截图目录](screenshots/cutover/) 和根 HANDOFF.md。原 [REAL103](REAL103.md) 仅作上轮对照。

## 真实副本

在 0700 临时目录先验证六份源文件和复制内容 SHA256 一致，交易、资金、模型和信号原始副本只读。实际行情取本地缓存与公开行情。测试期间行情缓存仅在副本中刷新。原件 6/6 哈希及四份私有副本均未变。无删账、补账、券商对账或模拟行情混入。未重新核实券商原始流水及行情源准确性。

2026-12-24 全账户 ready。103 笔交易、28 笔资金与上轮一致，BOXX 最终持仓与用户确认值一致，逐笔未见负持仓。**账本推导的纯现金为负**，与配置接口一致，原因未判定。正式执行被拦截，压测不可用，配置保留实际行，不绘制包含负数的占比环。无可执行清单。收益可复算不代表可用资金已经核对。

独立按日期累计买卖、公司行为、佣金及入出金，用相同收盘价逐日估值。1D、本月、本季、本年、滚动一年、成立以来均核对通过。逐点 TWR、卡片 TWR 和 QQQ 误差小于 0.000001 个百分点。按各期日末现金流及 MWRR 回推终值，残差与区间盈亏误差均小于 0.01 美元。v1.3.1 同期卡片一致。各证券股数、市值、现金及比例核符。配置合计按行取整后完全相符，与未舍入净值之差在 [0.01, 0.02) 美元内。保留现行口径。

## 浏览器与隔离方式

自动审批拒绝通配地址监听，即使原实现限制了 lo0 接口。显式绑定 127.0.0.1:1001 也被系统拒绝。未改端口。隔离 Flask test_client 逐一验证所有注册 POST 拒绝写入。根页面、原样业务模块与真实 GET 响应在受限目录内离线回放，使用预览内的 Tailwind 和 Chart.js 库，未引入模拟账本、未加载外部图标字体。CSP 禁止外联。此路径不覆盖浏览器直连 1001、服务重启或生产环境。手机为模拟视口。

ego-browser 2.3.1 等待实际内容加载后检查。两端五页均为只读验收模式，无可见写按钮、确认或设置表单。五项导航可见，手机触点可达。页面无横向溢出、未捕获 JS 错误、未匹配的回放请求、NaN 或 Infinity。截图统一遮数、隐藏图表和交易行，验收断言在遮挡前执行。原始截图方案未通过审批，最终对信号和复盘也应用统一遮罩，临时目录复查后保留以下十张。

| 页面 | 1366×920 | 390×920 | 已核对内容 |
|---|---|---|---|
| 收益概览 | [桌面](screenshots/cutover/1366-returns.png) | [手机](screenshots/cutover/390-returns.png) | 三幅图表有数据，GMAS 显示预计日期，旧版和全账户恢复 |
| 资产配置 | [桌面](screenshots/cutover/1366-allocation.png) | [手机](screenshots/cutover/390-allocation.png) | 六行含纯现金，提示负余额和定档后展示目标、偏离 |
| 交易历史 | [桌面](screenshots/cutover/1366-history.png) | [手机](screenshots/cutover/390-history.png) | 资金 28，交易默认 68，全选 103 |
| 模型信号 | [桌面](screenshots/cutover/1366-signals.png) | [手机](screenshots/cutover/390-signals.png) | 无正式档，监控仅供观察，执行受阻 |
| 策略复盘 | [桌面](screenshots/cutover/1366-review.png) | [手机](screenshots/cutover/390-review.png) | 实盘尚未开始，旧版时间线、归档曲线、家庭版回测、压测不可用提示及切回 |

独立 preview/index.html 另测两端。模拟交易新增、改价、删除及资金新增、改额、删除共六步，逐步核对 [预期值](../../../preview/regression.json) 中的净值、收益、配置、漂移、复盘和笔数，刷新恢复。异常收益提示和重新加载恢复通过。

## 合成演练与独立审查

独立临时文件、断网行情提供器和受控美东时钟调用原业务接口。覆盖分界前、12 月 31 日收盘定档、2027 年 1 月 4 日首次执行、无成交展示、跨期现金和持仓、成交后现金与配置和收益及复盘、2 月 1 日已入账补仓只买不卖。另验缺失、过期和无效行情、定档失败、证据缺失、重复确认与成交关联、重复入账、旧版归档只读。没有模拟成交进入真实副本或正式入口。

独立 Reviewer /root/reviewer 在 ca2cac34 初版复现坏账本回退为空、篡改权重仍可执行、历史超卖买回后放行、合法空账本误报和补仓误列保持。5d251bb1 复验修复。f96beab5 增加余额提示后，独立 88 项通过、1 项跳过，含自写首日和次月成交闭环、异常探针，并独立复算真实副本、独立运行 ego 双端五页与归档压测。控制台和截图由开发端检查。补跑云端合成测试发现恢复脱敏旧月时缺少私有价格，修复后复验。无真实正式快照，本次浏览器结果不替代实盘期重新验收。


## 复验命令和候选

开发候选为本地工作树内容指纹，非 Git 提交。旧版 6db5bd6a 的脱敏历史恢复通过 4 个云端测试、17 个相关业务测试和 1 个独立投影安全测试，复验范围有重叠。最后的前端变动只涉及数字框滚动失焦以及重新生成两份脚本。375px 下对模拟交易批量粘贴、筛选编辑、滚动并提交，修复前 61.00 被滚轮改为 60.94，修复后保持 61.00。断开模拟信号请求后能重试恢复。375px 真实回放五页均无页面横向溢出。双端截图复用布局未变的 f96beab5，未重新生成截图。

```sh
shasum -a 256 server.py engines/*.py js/main.js index.html preview/index.html tests/test_cutover.py | shasum -a 256
# 2fca65d3af5c80429f521b5f19c4c5819aa7c7d1c188b91169a102196ae7d910
python3 -m pytest -q -rs tests/{test_cutover,test_gmas_m2,test_m4_ledger,test_m4_nav,test_m4_review,test_m5_drill,test_cloud_sensitive,test_m5_cloud,cycle2,probe2,projection_probe}.py -k 'not workflow'
```

测试命令仅在无真实流水的隔离工程运行，最后三个文件见[独立验收附件](CUTOVER_PROBES.md)。真实数据验收必须另建受限副本并设置 GMAS_READ_ONLY=1。该开关不会自动复制文件，也不会禁用行情缓存更新。没有监听真实账户服务。

最终指纹 2fca65d3 的开发端合并回归为 92 通过、1 跳过、3 项工作流排除。环境提示 urllib3 与 LibreSSL 版本兼容性警告。独立 Reviewer 核对仅滚轮处理和生成文件变化，隔离重生成指纹不变，相关回归 24 通过、1 跳过，375×920 和桌面模拟滚动后成交价格均保持 61.00。上述计数有重合，不累计。最后一轮复用未受滚轮处理影响的真实副本复算与双端截图。

收工已关闭 ego-browser 空间，1001 未运行本轮监听。SHA256 再核 6/6 原件一致，4/4 私有副本一致。十张 PNG 经尺寸和哈希回读，本轮 0700 临时目录及其中的账本、响应与回放页已移除，未清理其他轮次目录。

## 剩余事项

- P0 正式执行仍受资金条件阻塞。当前仅证明账本推导的现金为负，不能判断券商余额。M7-11 暂停，未经另行授权不开展对账。不得以模拟资金或手填金额覆盖这一状态。
- P1 在允许本机安全监听 1001 的环境完成隔离重启与浏览器直连复核。月末核对真实行情、唯一有效正式快照及首个有效执行日，执行前需有足额已确认现金、无未清挂单和完整成交证据。归档冻结、备份和回滚按[原迁移方案](MIGRATION_ROLLBACK.md)执行。本轮没有实际迁移。
- P2 配置按行取整的美分差异保留。默认解释器没有 Playwright，既有粘贴筛选用例跳过，已用 ego-browser 覆盖同类模拟操作。未运行 3 项工作流测试，未验证 GitHub 托管环境、线上真实路径、真机或生产发布。

<details>
<summary>原本地交接摘存（未提交历史，仅供溯源，不代表当前授权）</summary>

## 1. 任务与基线
UPG-GMAS-2.0-001 V1.4 · GMAS-M7-12（本轮本地编号）。[前序交接及授权证据索引](HANDOFF_PRE_M7_12.md)。本地 main 2004c6a，远端 ea275b57，未整合。沿用 M7-10 隔离候选 fde69a33 加其四文件补丁。修改前五项前端与测试输入逐字节同工作树，修改后已回读。

## 2. 需求与授权
用户当轮暂停 GMAS-M7-11，历史账本独立待办。只用模拟数据开发和验收新页面，真实收益异常显示“数据待核实”。禁止改真实数据、发布。未提交推送，未启动真实服务。

## 3. 完成与证据
收益概览与实盘、归档复盘异常保护。六周期卡片和曲线校验，切换时隐藏旧指标。复盘保留可用的执行信息。js/main.js SHA256 14ccc1ef7844adb0af4b7fdc0e668a399df2ecee73417d7ac99aa94e02e1c7c3。
隔离目录 /private/tmp/gmas712/final。初版静态复盘复用了缓存，修订测试改为先验正常再切换本月注入异常。unit.log 29 通过，mobile.log、desktop.log 各 2 通过。截图见 docs/initiatives/UPG-GMAS-2.0-001/screenshots/m4-pending-390-True.png 和 m7-12-live-390.png。开发 GMAS-M7-12-DEV /root 约 6 分钟 ESTIMATED（时钟，含等待），Token、人工 UNKNOWN，无硬预算。

## 4. 独立待办
GMAS-M7-11 TODO 已暂停，不阻塞页面。私有步骤保留 .git/gmas711/HANDOFF.md，旧 NEXT_ACTION 暂停，须用户明确恢复。M7-10 发布限制保留。合成测试无法判断结构一致的真实流水是否正确。

## 5. NEXT_ACTION
GMAS-M7-12 本地 DONE，禁止外发。独立验收 GMAS-M7-12-R2 /root/audit 对 14ccc1ef 定向 Chrome 合成 10 项通过，复用初审 27 项，耗时、Token 和人工 UNKNOWN。仅在上述隔离副本运行 GMAS_UI_DEPS=/private/tmp/gmas712/evidence PYTHONPATH=/private/tmp/gmaspw python3 -m pytest -q tests/test_{m4_browser,m4_nav,m4_review,cloud_sensitive,release_quality}.py。浏览器需本机 Chrome。

## GMAS 本地整合 · DONE
用户仅授权本地整合、独立模拟与 ego-browser 验收，未改真实账本，未提交或发布。远端 HEAD c502ea18，未整合。js/main.js fd2daaaebf1a，preview/index.html af5304ee331d。见 [离线入口与验收](../../../preview/README.md)。隔离 pytest 40 通过，另新增金额脱敏 1 通过，原 Playwright 1 跳过，交互改用 ego-browser 通过。GMAS-LOCAL /root 桌面、/root/integration 独立手机，六步结果一致，空间 closed。耗时、Token、人工 UNKNOWN。NEXT_ACTION 无，M7-11 仍暂停，发布限制保持。

</details>
