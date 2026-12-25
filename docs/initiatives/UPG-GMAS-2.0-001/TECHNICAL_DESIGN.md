# 天府 v2.0 GMAS · 技术设计

UPG-GMAS-2.0-001 · V1.4 · 以下为拟实施契约。公式以[策略规格](STRATEGY_SPEC.md)为准，切换流程见[迁移方案](MIGRATION_ROLLBACK.md)。

## 架构与职责

保留 Flask 单体、端口 1001、原生 JS 与 GitHub Pages。保留 /api/version。所有写操作使用 POST。不得引入 Node.js、npm 或新前端构建链。项目外研究文件仅为离线核验输入。

| 模块 | 责任 |
|---|---|
| server.py | HTTP、现有账本和公司行为、调用独立模块，保留原接口兼容层 |
| engines/gmas_market.py | 单标的行情、价格口径、交易日历、缓存与质量报告 |
| engines/gmas_engine.py | 纯函数，从同一行情截面输出指标、门禁、原因码、档位、目标 |
| engines/gmas_rebalance.py | 给定持仓、资金、报价、约束与目标，输出漂移和有序建议，禁止写账 |
| engines/gmas_history.py | 月末快照、修订、执行关联与旧版归档 |
| engines/performance.py | 全账本时间线、时期窗口、账户收益与基准 |
| engines/gmas_review.py | 实盘执行评价、多资产情景和联合抽样 |
| compute.py | Flask test client 预计算、公开字段投影、文件集校验及版本化 |
| scripts/import_gmas_backtest.py | 导入已验证的家庭版研究产物，旧 import_backtest.py 保留 |
| index.html、js/common.js | 骨架、路由、静态文件映射、版本缓存、统一敏感遮罩 |
| js/tabs/ 下五个源模块 | 各页呈现与事件绑定。保护 review.js 内的 doInit、粘贴和账本编辑逻辑 |

只修改 JS 源模块后用 scripts/concat_js_modules.py 生成 js/main.js。保留五个 Section 和 Hash 路由，归档子页支持浏览器返回。首次加载仅请求当前页依赖。移除 allocation.js 调用重型信号加载的隐式依赖，目标数据取快照。禁止浏览器独立重写策略计算。

## 数据与版本

- data/trades.json、fund_records.json 维持原数组。历史行无需批量回写。action 为买入或卖出，type 保留定投、投弹、投机、现金管理、分红、合股拆股，新增再平衡。可选 strategy、batch_id、signal_month、rebalance_reason。新入金填坑记定投及 cash_fill，换挡、越界、首次切换记再平衡及 gear_change、drift、initial_transition。BOXX 可参与再平衡。新写入未知类型返回校验错误。公司行为继续限定自动同步，分红仅增股，拆股同日成对，均不改变总成本或伪造资金流。
- 区间筛选前保留原记录索引和账本版本。更新、删除校验原记录，冲突返回 409 并重新加载。新增入金可带稳定 ID，旧记录采用可核实引用，重复或歧义禁止重复分配。
- data/model_state.json 增量扩展 schema_version=2。保留原 settings、投弹、保险及未知字段。legacy 保存 v131_frozen、archive_end_date、archive_version。gmas 保存 engine_version、config_revision、v2_start_date（默认 2027-01-04）、deadband（固定 0.08）、execution_policy、allow_fractional_shares（默认 false）、monthly_contribution（source、month、planned_amount、linked_fund_ids）、last_confirmed、last_execution。无模式字段。手填模拟金额默认不持久化。缺字段只在内存补默认，读取不落盘。写入加锁、校验版本、同目录临时文件原子替换。
- signal_history.json 冻结旧信号。私有 gmas_signal_history.json 用 signal_month 唯一定位正式记录，含 as_of、status、engine_version、config_revision、snapshot_id、previous_gear、gear、subscenario、scores、flags、reason_codes、target_weights、quality、execution_date、execution_status、revision。修订保留旧快照及原因。成交按批次关联，不能由信号推定已成交。
- 上述私有数据、归档原件、缓存、备份和临时文件须排除 Git 与 Pages。新增忽略规则、文件和脚本属于未来开发。敏感状态不放在公开静态路由下。

## 行情与缓存

按 Yahoo 代码去重共 19 项。趋势 QQQ、BRK-B、IAU。隐波 ^VXN、^VIX、^VIX3M。利率 ^TNX、^MOVE、^IRX。信用 HYG、IEF。广度 XLY、XLP、SMH、RSP、SPY。额外实盘估值 QLD、QQQM、BOXX。账本 BRK.B 映射 BRK-B，QQQM 不得映射成 QQQ。保留历史账本其他证券的估值能力。回测代理单独加载。

- 复用 yf_symbol、market_symbol 和全局 _YFIN_HISTORY_FETCH_LOCK，按标的串行 Ticker.history，失败时仅单代码 download 回退。禁止并行日线或批量列表下载。区分 Close 和 Adj Close，检查日期、正值、比例分母、币种及异常串台。缺复权价不回退 Close。
- 以纽约交易日历为主轴，按指标窗口校验，不对整张矩阵统一删除缺值日期。冷启建议拉取约 480 自然日，按有效窗口不足补取。盘中内存 TTL 建议 5～15 分钟，同键并发去重。gmas_market_cache.json 保存日线，增量补取及覆盖最近交易日，复权因子变动重建受影响窗口。收盘后强制复核。gmas_indicator_cache.json 按行情指纹、截止日、算法版本和确认状态缓存。
- 现有 _CACHE_VERSION=10，共享行情结构或日期逻辑变更时递增至 11。GMAS 行情、指标和月度历史分别从版本 1 管理。账本、报价及参数变化失效执行单，不必清空全部历史行情。
- ready 才可定档。provisional 仅盘中预览，stale 显示上次时间，partial 列缺项，invalid 报错。后四种均禁止新正式执行单。保留上个有效快照，不自动降至 G4。展示 as_of、fetched_at、missing_symbols 与原因码，内部行情详情不外发。

## 账户计算

以美股业务日期划分 era。all 全部，v131 在分界日前，gmas 从分界日含当日开始。先全账本构建每日持仓和纯现金，再按时期及周期交集截取。收益起日取时段起日、时期起日、首次持仓日的最大值，分段前收盘作期初锚，不丢首日涨跌和出入金。1D 保留日涨跌。历史周期以相应时期末日为锚。无有效期间返回空态。

- 纯现金 = 净出入金 − 普通买入金额 + 普通卖出金额 − 佣金。保留历史出金备注符号处理，BOXX 单独估值。账户净值 = 全部证券市值 + 纯现金。资金利用率明确标注分母及是否排除 BOXX，按区间末持仓算，不复用今日仓位。
- account_nav 默认。仅外部出入金作为账户现金流。建议无时刻记录统一按日末约定，日收益 = (期末净值 − 当日净外部流入)/前收净值 − 1，逐日链乘。首次从零启动单独建立有效基值，无法确定则给原因。MWRR 以期初负净值、入金负、出金正、期末正净值按日期求解，披露区间与年化转换，无唯一有效解时返回未知。买卖与费用已进入净值。legacy_security 只供旧算法核对，禁止混接曲线。
- QQQ 为主基准。保留季度首个交易日收盘后恢复 60% QQQ、25% BRK.B、15% IAU 的混合基准及旧口径说明。账户同现金流 DCA 与旧年度计划 DCA 分开命名。比较统一时间、现金流、复权与费用说明。旧风险指标保留 DGS1，GMAS 指标披露 IRX。名义纳指敞口 = 2 × QLD 权重 + QQQM 权重，不代替统计 Beta。
- 压测用真实持仓及四档代表权重，覆盖科技下跌、高波震荡、利率冲击、流动性危机、双锚承压、月中暴跌及换挡后反弹。优先真实 QLD 日收益，代理按日复合并标注，禁止月跌幅直接翻倍。现金计入，同步多资产区块抽样，建议固定随机种子和 30 个交易日期限。输出分位数、回撤、亏损概率及尾损。缺关键行情不静默删除资产。固定持仓压力与动态策略模拟分别标注。

## GET 与公开文件契约

下表路径省略 /api/ 与 data/computed/。E 为空、-v131 或 -gmas，分别对应 era=all、v131、gmas。P 为交易汇总 all/year/month，R 为复盘 all/1m/3m/1y/1y_roll（全部、本月、本季、本年、滚动一年）。参数缺省 all，禁止未列路径拼接。文件名中 {E} 等表示替换。每个组合由 compute.py 与 _mapApiToStatic 同步覆盖。

| GET | 本地返回主字段 | 公开文件 | 公开边界 |
|---|---|---|---|
| version | updated_at、能力、schema_version、构建版本 | version.json | 云端写能力关闭，无路径及私有标识 |
| fund-records | 全数组，日期、金额、备注 | fund-records.json | 金额 null，去备注及私有 ID，云端隐藏入口 |
| trades | 全数组，方向、类型、价格、股数、佣金 | trades.json | 保留 price，shares、commission、amount、gross_dividend_usd 置 null，去自由文本与私有引用 |
| trade-summary?period={P}&era= | 进出、净额、佣金、笔数、利用率 | trade-summary-{P}{E}.json | 仅笔数、时期、比例 |
| returns-overview?era= | cards、chart、risk_metrics、strategy_driver、benchmark、method | returns-overview{E}.json | 百分比与归一化曲线，去真实净值、损益、股数及图表金额 |
| monthly-returns?era= | rows、since_date、data_as_of | monthly-returns{E}.json | 日期与收益率 |
| allocation | rows、total_value、risk_total、target、drift | allocation.json | 公开比例及行情，去股数、市值、现金及总额 |
| asset-analysis/{symbol} | metrics、trade_attribution、buy_points、cost_series | asset-analysis-{symbol}.json | 保留允许的均价、现价、比例，去数量、金额、私有成本序列，跳过纯现金 |
| signals | v1 最后快照 | signals.json | 旧版脱敏，保留行情，去预算、池余额、指令及金额 |
| signal-history | v1 entries | signal-history.json | 保留信号分位、推荐倍率与事件，移除实际执行数据 |
| strategy-review?period={R} | v1 时期复盘 | strategy-review-{R}.json | 仅允许的比例、事件及计数 |
| stress-test | v1 原压测快照 | stress-test.json | 仅比例、分位数 |
| gmas/signals | monitor、confirmed、indicators、flags、quality | gmas-signals.json | 档位、指标、目标与时间 |
| gmas/signal-history | entries、engine_version | gmas-signal-history.json | 公开月末字段，无订单和私有批次 |
| gmas/rebalance | decision、reason、drift、targets、sell_orders、buy_orders、fees、cash_after、residual_drift | gmas-rebalance.json | 只留决策类别、档位、阈值、漂移、目标，去订单、费用及所有资金，execution_allowed=false |
| gmas/settings | 分界日、死区、交易单位、资金来源、版本 | gmas-settings.json | 仅公开策略参数，去金额和资金引用 |
| gmas/review?period={R} | 账户收益、跟踪差、换挡、纪律、归因 | gmas-review-{R}.json | 比例、计数，无执行详情或自由文本 |
| gmas/stress-test | scenarios、percentiles、assumptions | gmas-stress-test.json | 假设及风险百分比，不含真实规模 |
| archive/v131/meta | 截止、来源、完整性 | archive-v131-meta.json | 仅公开摘要 |
| archive/v131/signals | 冻结快照 | archive-v131-signals.json | 同 signals |
| archive/v131/signal-history | 历史记录与来源 | archive-v131-signal-history.json | 同 signal-history |
| archive/v131/review?period={R} | 分期复盘 | archive-v131-review-{R}.json | 同 strategy-review |
| archive/v131/reserve | 备弹池和投弹摘要 | archive-v131-reserve.json | 次数、比例、事件，移除资金和执行数量 |

兼容路由与归档只读取同一个冻结源。现有 signals GET 保存状态和追加历史的副作用必须拆除。旧 settings 和自然语言建议可能泄露金额，不直接透传。静态回测继续通过 /data/backtest/ 提供，保留 v1.3.1-{10y,20y,30y}-{summary,nav,trades}.json。家庭版使用 gmas-20y-{summary,nav,signals,trades,weights}.json，仅含归一化模拟资料、理论目标与公开假设，独立做发布扫描。

## POST 契约（仅本地）

| 路由（省略 /api/） | 请求及行为 |
|---|---|
| fund-records、fund-records/update、fund-records/delete | date、amount、note，更新附 index，删除传 index，保留现有成功响应 ok |
| trades、trades/update、trades/delete | date、symbol、action、price、shares、commission、type 及可选批次字段，更新或删除用原 index |
| corp-actions/sync | 可选 symbol，返回 ok 和同步统计，保持幂等 |
| update-settings | 仅允许通用现有配置，冻结 v1 参数 |
| gmas/settings/update | v2_start_date、allow_fractional_shares、资金来源与 revision，返回生效时间、配置版本。归档后分界变更不得静默重分历史 |
| gmas/rebalance/preview | cash_source、new_cash、quantity_step，返回模拟标识、预算、残余漂移与有序建议，不入账 |
| gmas/month-end/confirm | signal_month、snapshot_id、revision，按相同校验幂等确认或补录，自动定档不依赖手动点击 |
| gmas/execution/update | batch_id、status、trade_refs，仅关联已录成交并更新进度 |
| gmas/market/refresh | 指定刷新范围，返回质量及数据日，禁止直接确认交易 |

执行单本地行需含序号、标的、方向、当前与目标股数、建议股数、参考价、预计金额、费用及原因。错误统一 ok=false、error_code、message、retryable。400 参数无效、409 版本冲突、422 约束失败、503 行情不可用。错误与日志不得含账本内容。

## 发布与隐私

保留现有 Secrets、盘中及收盘后 cron、串行计算与版本缓存。隔离恢复临时账本后，公司行为仅同步至临时副本。读取冻结 v1 公开产物、既有 GMAS 月度历史与最新已同步配置。只追加通过完整性校验的月末记录，缺历史不得从空集合静默覆盖。云端快照不能覆盖本地私有执行状态。若同月份配置版本或目标冲突，保留原记录并提示核对。

compute.py 从现有未匹配直通改为逐文件嵌套白名单，未注册文件、字段或敏感扫描失败时停止发布。先在隔离目录校验完整集合，清除不再需要的旧公开产物，最后生成 version.json，整批提交，仅允许 data/computed/ 公开产物。冲突先核最新版本再重算，不覆盖较新历史。Actions 缓存仅限公开行情。

github.io 初始化与 doInit 均强制 __sensitiveHidden=true，禁用显示切换和 POST。保留交易价，股数、佣金、总额及管理列使用 cloud-hide-col，其余金额和数量走 _m() / _usd()。检查 tooltip、图表、复制、缓存和导出。静态 JSON 即使直接打开也不应含敏感值。
