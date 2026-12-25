# GMAS-M6 上线前验收 · NO-GO

UPG-GMAS-2.0-001 · V1.4 · 2026-12-24 HKT · FULL L3。用户当轮明确授权。全局 3734cfc95f76eef86d879f069deecb14abfe107b 与技能 59f46e5af2d61a73bd0e788f749802f52300cdce 的开发 1.5.2、审查 1.2.2 入口已与本机 cmp 一致。项目端口 1001，未变更 server.py 或重启原服务。

**正式上线 BLOCKED**。隔离验收 PASS 不能消除对账 FAIL、历史隐私风险、未来月末缺证及平台门禁。原数据未改，未正式冻结、提交、推送、同步 Secrets、触发 CI、发布或交易。

## 01 迁移准备

- PASS。独立于测试副本，在本机权限 0700 的临时目录保存四项私有输入副本及校验清单。开工复制与收工逐字节回读一致。日期均早于预设切换，模型可解析。Decimal 逐笔复核出入金方向、买卖、佣金与纯现金，分红增加股数，拆股成对且不扣现金。现金与应用一致。无券商对账单，外部余额和未完成订单 BLOCKED。
- FAIL。持仓按证券统一别名后仍有负数，订单引擎返回 negative_balance。存在无 ID 记录和完全相同的成交行。仅内存排除相同行仍不能消除负值，无法归因于重复录入。禁止自动去重、补期初或调平。真实连续净值及跨界收益验收 BLOCKED。合成跨界首日、TWR 连乘、MWRR、别名及公司行为回归 PASS。
- 旧档候选仅私有保存原时间线、模型状态、截止目标及缺口，未置为可用冻结文件。历史日期唯一，有来源标志，未覆盖建仓至最新收盘全部交易日。无法证明缺日当时信号，也无完整终期信号、五期复盘、备弹池与旧压测证据。可追溯补算须标 reconstructed，成交推导标 derived。实际冻结 BLOCKED。
- PASS。另目录恢复后追加合成成交，逐笔前缀和费用后现金变化一致。合成损坏恢复、幂等、增量引用和公开集替换失败由 M5 回归覆盖。临时副本不承担长期灾备。XNYS 2026-12-31 后首个交易日为 2027-01-04，日期规则 PASS。实际月末及成交窗口 NOT_RUN。

## 02 真实行情与性能

Darwin、Python 3.9.6、LibreSSL 2.8.3。无账户副本逐个调用 Yahoo，独立缓存。首轮 FAIL，芝加哥午夜转纽约变为 01 时，VIX、IRX、TNX 被误判。gmas_live 保留交易所当地日标签，拒绝非午夜，GMAS 缓存版本 3 作废旧结果。跨夏令时反例通过。未调整策略或权重。

复测 PASS。19/19 最新有效日 2026-12-23，指数 Close，证券趋势 Adj Close、交易估值 Close，QQQ 信号与 QQQM 执行分离。趋势、波动、利率、信用及广度相关窗口齐全，按策略开关计算。依 QLD、QQQM、BRK.B、IAU、BOXX 顺序，12-23 监控 G2 为 0/62/22/0/16%，11-30 月末重算 G3 为 0/0/38/0/62%。后者仅在临时测试配置放开历史窗口验证定档路径。默认配置 confirmed 为空，符合切换前要求。缺失、断网、过期、异常、串台和修订保护使用合成注入。

| 样本 | 实测 | 判定 |
|---|---|---|
| 19 项重新取数和双日计算，已初始化日历 | 16.56 s，缓存复读 86.76 ms | PASS，非进程冷启 |
| 真实缓存回放、空账本、Flask 热查询各 20 次 | 信号 P95 290/237 ms，调仓 231/187 ms | 信号 PASS，调仓首轮 FAIL，复测 PASS，未稳定达标 |
| 同条件本地预计算 | 46 文件，1.47/1.94 s | PASS，真实 CI NOT_RUN |

urllib3 v2 发出 NotOpenSSLWarning。已能拉取行情，仍需在受支持 OpenSSL Python 上复验，保留 TLS 校验。无手机真机证据，BLOCKED。

## 03 远端和隐私

HEAD 2004c6a3617856c89f556bda9f51fbce4e55dd8c。fetch 和末次 ls-remote 核实 origin/main 为 ea275b5723ba5fab758060b2bc4e0d3656b6ae64。领先 68 提交，逐提交无 computed 以外改动。20 个树差异为配置、四个标的分析、月收益、收益概览、信号及历史、五期复盘、压力、三期汇总、交易和版本。git archive 远端后覆盖候选代码、测试、静态回测及文档，保留远端 computed，集成回归 PASS。M7 重新 fetch 后从最新远端另建集成分支，按审定路径清单移植，排除私有数据、研究、日志及旧 computed，冲突停止，重新核指纹。原现场不重置。

**历史隐私 FAIL**。扫描远端可达 computed 下 12156 个 JSON 对象，进一步解析旧 trades.json，确认存在非零股数或佣金字段。未记录值。当前两端树抽查还命中备注和均价字段。仓库可见性、历史访问者、分叉及缓存传播未知，不能断言已对外泄露。新投影不能清除旧历史。先由所有者核查访问范围和处置方案，未授权改历史或权限。三个原始账户路径在本地可达提交按路径检查无命中。

忽略规则覆盖私有输入、缓存及暂存。core.hooksPath 为 .githooks。修复前置文件、Python、版本脚本异常及 main 缺同步脚本时错误放行。前置检查失败现在也会阻止非 main 推送。钩子仍可能自动提交 CHANGELOG，应先核暂存区及实际待推引用。仅使用模拟同步。四项输入分别 Base64 后按脚本单项 49152 字节限制检查，前三项和未完成候选当前均在限内。最终归档及模型附正式确认后须重测。摘要最后写入，五项一致性、半批拒绝、公开嵌套白名单、同版缓存、发布前批次校验和失败保留旧集在合成环境 PASS。真实 Secrets、Actions、Pages 和生产回滚 NOT_RUN。

## 04 回归与证据

M5 原指纹 8028a9414eea78d358282b2eec4766c6000361307849b4940b98792d99cfcc60 已复现。保留 /private/tmp/gmas5-extra.log，SHA256 b4a2f8428abcc68afb8235312d1aef839dd35b5947f7f5fb60b4dc9f89c08e85。M5 报告保留原失败分类。

1. 建仓起点过滤。
2. 月末信号与实际投入。
3. 投弹等级、金额与比例。
4. 月净投入扣除卖出。
5. 备弹翻倍。
6. 实际下单日、全年池及等级。

以上六项保留旧数值断言，先用原重建函数生成合成证据，再验证两条冻结读取路径等值、无重建、文件不变。第七项核对归档入口与旧图移除，浏览器覆盖归档导航。第八项使用有入金账本，验证 MWRR 终值 7%、卡片及基准，并核对两期冻结超额独立于实时曲线。八项 PASS。

临时证据 /private/tmp/gmas6wx 下 market.log、market2.log、perf.log、perf2.log、all2.log、hook.log、ledger.log、ui2.log。临时日志可能被系统清理。复现使用隔离目录和 M5 离线依赖。先按下式核对最终指纹，范围沿用 M5 加 pre-push，排除验收收据与私有文件。

```zsh
cat .githooks/pre-push .gitignore .github/workflows/compute.yml sync-secrets.sh requirements.txt server.py compute.py engines/*.py index.html js/*.js js/tabs/*.js scripts/{check_gmas_service,concat_js_modules}.py tests/*.py data/backtest/*.json docs/initiatives/UPG*/{CHANGE_SPEC,STRATEGY_SPEC,TECHNICAL_DESIGN}.md | shasum -a256
GMAS_LAB=/Users/wangyl/Documents/Cursor/trading-calculate python3 -m pytest tests -q -rs --ignore=tests/test_pre_push_hook.py --ignore=tests/test_gmas_m3.py --ignore=tests/test_m4_browser.py
PYTHONPATH=/private/tmp/gmaspw GMAS_UI_DEPS=$PWD/ui2 python3 -m pytest -q tests/test_gmas_m3.py tests/test_m4_browser.py tests/test_m4_ledger.py::test_paste_edit_filtered
# 以下仅在原项目运行
python3 -m pytest tests/test_pre_push_hook.py -q
```

开发 242 + 9 Chrome + 7 钩子 = 258 PASS。无 Git 副本的 hooksPath 失败已在项目补验，跳过的 Playwright 账本项已补跑。Chrome 首轮停顿中断，重新隔离运行 8 项通过，另账本 1 项。390/1366px、本地与云端只读模拟覆盖收益、信号、配置、复盘、交易五页及跨页口径。无生产访问。

## 05 独立验收原文

# GMAS-M6 独立 Release Review
UPG-GMAS-2.0-001，V1.4，/root/release，L3 FULL。用户批准隔离复核，无真实账本访问，无发布授权。

R1 291ac39662eb95578f6fa7e14d1e3fb5391f6bbe19c0f0e3d920231d7fa5ad01 FAIL。P1 GMAS-010、017。engines/m4_review.py _archive 与 engines/cloud_inputs.py decode 只要求 review 非空。仅放入 all 的合成冻结档在 meta 返回 complete=True，1m 实际 unavailable。预期拒绝传输未全的五期复盘。建议共享五期有效性检查并补反例。R1 在无 Git 元数据副本运行 tests 除 test_gmas_m3、test_m4_browser，247 通过、1 跳过（缺 Playwright）、1 失败（无 Git 配置），均由专项补跑。证据 ../gmas6revwx/review.log。
R2 f839091c71f610b8d022ca4d34b97248d413352f1b5d2a4c331b58dd2e6648e7。上述缺陷已改，独立合成仅 all、完整五期、单期 unavailable 判定分别为 False、True、False。此项 PASS。读取公开行情日志，19 个标的可用，12-23 监控 G2、11-30 重算 G3，非正式确认。正式定档须等 12-31 收盘。未访问网络。LibreSSL 警告待处理。
GMAS-012/013、账本。../gmas6revwx/uireview.log 8 项通过，ledger.log 14 项通过，合计含 9 项 Chrome。合成双模式 390、1366px。仅冻结完整性分支和云测试改变，无冻结档场景的完整性均为 False，复用本次独立回归。原项目单独运行 python3 -m pytest tests/test_pre_push_hook.py -p no:cacheprovider -q --tb=short，7 通过（19.68s）。禁止生产操作。
真实对账 FAIL（主控脱敏报告，仅据其判定，未访问原文），正式迁移、归档与上线 BLOCKED。需要原始凭证复核负持仓、重复疑点和历史缺口，禁止消差或以缺期冒充完整。真机未核，真实 Secrets、CI、Pages 和生产回退 NOT_RUN。
R2 review.log 229 passed 91.99s，另 7+14+8，共 258 通过。GMAS-001～018 合成隔离适用回归 PASS，真实上线 NO-GO。命令 GMAS_LAB=/Users/wangyl/Documents/Cursor/trading-calculate python3 -m pytest -q tests --ignore=tests/test_m4_browser.py --ignore=tests/test_gmas_m3.py --ignore=tests/test_pre_push_hook.py --ignore=tests/test_m4_ledger.py --tb=short。约 4 分钟 ESTIMATED 本机时钟，Token 和人工 UNKNOWN。

追加核验。最终指纹 0fd0b00b4a8557c1b7395b2e4f10af89ed835d8ebd8d35bfd522450268eb3ed1，fp.sh 所列 82 个文件逐字节比对，唯一差异是 CHANGE_SPEC 末尾新增 M6 授权说明。内存去除该段后复原 f839091c71f610b8d022ca4d34b97248d413352f1b5d2a4c331b58dd2e6648e7。复用 R2 隔离 258 项 PASS，未重复运行。主控脱敏报告显示历史公开对象可能有敏感字段，仅凭键名不能判定泄露。M7 需受保护核验历史对象实际暴露范围及处置，在完成前额外阻断上线，未审阅历史账户原文。

## M7 建议次序与最小授权

1. 先仅授权私有凭证只读对账及历史暴露审计。查清负持仓、重复疑点、缺失信号和外部余额。需修账或处理历史时另列固定对象与备份方案，单独批准。无证据则停止。
2. 在 OpenSSL 环境复测性能和双价格，真机验证。另授权独立分支整合及指定文件的本地提交，禁止携带研究和账户原件。复核历史隐私处置、冻结候选和 L3 结论。
3. 月末有效收盘后短暂停录，另批最终备份、五期归档冻结和本地迁移，核对前后余额、持仓、版本、首次月末档及跨期收益。日期失效时重新评估，不自行改参数。保留回退点。
4. 先核实目标仓库、Pages 自动触发和工作流写权限，隔离发布路径。单独批准四项 Secrets 加摘要更新、指定引用非强推和真实 CI。确保钩子、定时任务和 Pages 不提前上线。验证重算时间、批次、脱敏、失败保护，再单独批准预览与生产发布。
5. 线上回读版本和五页，发现不符即暂停写入，按另批回退范围恢复合格公开集与兼容程序，保留最新成交并复核。未经授权不做生产回退或交易。
