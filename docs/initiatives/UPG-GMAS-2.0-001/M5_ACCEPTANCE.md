# GMAS-M5 · V1.4 整体隔离验收 PASS

2026-12-24 HKT，UPG-GMAS-2.0-001。L3，涉及账本、调仓、隐私及回退。用户当轮授权沿用全局 3734cfc95f76eef86d879f069deecb14abfe107b，技能 59f46e5af2d61a73bd0e788f749802f52300cdce，开发 1.5.2、审查 1.2.2，已对固定 Git 与本机入口执行 cmp。仅限合成数据、本地隔离。未调用真实 Secrets、远端 Actions 或发布操作。未提交、推送、切换版本或修改真实账本。

工作基线 2004c6a3617856c89f556bda9f51fbce4e55dd8c 加 M1～M4 未提交成果。远端 HEAD 只读核验 ea275b5723ba5fab758060b2bc4e0d3656b6ae64，未拉取整合。候选为工作文件内容指纹，不对应 Git 提交。首次 ccbb9dd7，复验 8028a9414eea78d358282b2eec4766c6000361307849b4940b98792d99cfcc60。

## GMAS-017 双模式

- 本地写入仍由本机负责。云端仅发布只读投影。测试将合成的四项输入解码至临时目录，核验最后写入的一致性摘要。公司行为只在副本执行。同步脚本附带最近正式月的公开字段，排除私有执行事件。缺冻结档、半批、同月冲突、断月、行情失败和归档变更均禁止替换。没有私有事件证据时保留未知。
- 每次云端生成先校验既有批次，恢复已确认的前月数据，再重算当月。连续两个月验证 2026-12、2027-01。纯现金 46 文件，持有 QLD 时 47 文件。白名单校验后整组替换，version.json 最后写入，batch 绑定其余 JSON 内容。仅缓存同版本响应。配置目标来自正式定档，公开 allocation 不再携带旧算法的目标、风险归一占比和偏离。
- push main、workflow_dispatch main、两条工作日 cron 共用串行任务。解析 YAML 后使用无网络的 Git 和 Python 命令替身执行真实工作流 Shell，模拟拒推后 fetch 并基于新公开集重算。真实 Python 生成另用 Flask 合成账本和交易日行情执行。工作流不配置缓存，计算输出不进入 Actions 日志。非公开目录变动时终止。未运行真实 GitHub 触发或写入，脚本测试不能证明平台权限、调度或网络可用。
- 升级前核对[回滚手册第六节](MIGRATION_ROLLBACK.md)。真实冻结归档和输入大小未核验。首次切换必须具备完整月末历史，已修订的正式快照如与重建结果不同需人工复核。

## GMAS-018 恢复与性能

- 私有恢复使用 5 文件起始备份、损坏副本、单独恢复目录。保留新增的一笔部分成交、费用及批次引用，对账股数、余额、旧档、扩展字段，验证重试幂等和旧授权失效。2004c6a 会误分类“再平衡”，仅演练兼容应用查询及恢复，未启动旧版写服务。
- 公开集在两代完整版本间切回再恢复，逐文件字节核对。独立审查另对 47 文件批次注入目录替换失败，旧集保留，临时目录清除。未演练物理掉电、真实平台或生产回退。
- Darwin x86_64、Python 3.9.6、Flask test_client，合成行情，固定时钟。开发 /root/drill 样本为空缓存进程已热 1 次 219.09 ms，信号 20 次 P95 68.88 ms，调仓 20 次 P95 81.19 ms，无新增行情调用。390px Chrome 根路径到显示账户分界日，本地 4 个数据请求，云端 3 个，实际读取本轮 46 文件临时集，生成用时 9.59 秒。信号深链 390/1366px 分别为本地 6、云端 5。真实冷行情 60 秒及 Actions 5 分钟目标未测。

## 独立审查与回归

R1 /root/m5review FAIL。前月历史仅在结果生成后合并，同档跨月的调仓会被误判为首次建仓。另发现旧配置目标混入公开 JSON、网络失败允许跨版本读取旧缓存及标题未统一。R2 已提前恢复历史、核对本地正式月与版本、移除旧目标字段、限定同批缓存、统一站名。月间用例验证本地与云端均为 drift，配置日常更新保留已确认月版，伪造冲突拒绝发布。

复现需要 M3 记录的离线依赖、Chrome 及 M1 离线 Lab。测试以临时文件和请求拦截运行，不要在原始账本直接执行 compute.py。复现命令如下。

```bash
cat .gitignore .github/workflows/compute.yml sync-secrets.sh requirements.txt server.py compute.py engines/*.py index.html js/*.js js/tabs/*.js scripts/{check_gmas_service,concat_js_modules}.py tests/*.py data/backtest/*.json docs/initiatives/UPG*/{CHANGE_SPEC,STRATEGY_SPEC,TECHNICAL_DESIGN}.md | shasum -a256
PYTHONPATH=/private/tmp/gmaspw GMAS_UI_DEPS=/private/tmp/gmaspw GMAS_LAB=../trading-calculate python3 -m pytest -q --tb=short tests/test_m5*.py tests/test_gmas*.py tests/test_m4*.py tests/test_cloud_sensitive.py tests/test_data_version.py tests/test_backtest_static_route.py tests/test_phase3_features.py::test_sanitize_signal_history_strips_actual_keeps_signal tests/test_composite_benchmark.py tests/test_position_timeline.py tests/test_corp_actions.py tests/test_risk_metrics.py tests/test_compute_workflow_cron.py
python3 -m pytest -q tests/test_pre_push_hook.py
```

开发 R1 143 通过，9 个浏览器测试在沙盒内启动失败，获宿主批准后独立补跑 9 通过。R2 将浏览器 9 项拆出，非浏览器 145 通过，109.73 秒。另有预推送钩子 6 项通过，使用模拟脚本。日志位于 /private/tmp/gmas5-dev2.log、gmas5-ui2.log。保留 urllib3/LibreSSL 警告。

扩展检查在独立临时项目副本运行其余旧套件，87 通过、8 失败，其中 1 个通过项与上述命令重复。详见 /private/tmp/gmas5-extra.log。未修改旧测试或计为通过。6 个 test_phase3_features 信号测试依赖旧 load_signal_history 回填及投弹重建，现契约使用冻结文件；另 1 项要求已移除的 chartSignalHistory。test_returns_chart_mwrr 提供无入金买入并要求实时收益与旧复盘一致，实际缺少 since。V1.4 以有资金的连续账本及独立冻结复盘为准，替代覆盖见 test_m4_nav、test_m4_review、test_m4_browser。全仓旧测试仍有失败。

R2 开发侧浏览器复跑 9 通过，251.53 秒，合计 154 项通过。另存 [8 张合成页面截图](screenshots/)，m5 前缀，True 表示云端模拟，False 表示本地。Chrome 使用已安装的浏览器和本地 CDN 脚本，全部页面请求经路由拦截。未对 1001 项目运行进程发起测试，未更改 server.py，无需重启。测试不是手机真机验证。

## 最终结论

独立 /root/m5review，L3 Release Review FULL，限本地隔离 PASS。R2 按上述命令将 test_gmas*.py 换为 test_gmas_m2.py、test_gmas_m3.py，使用 /private/tmp/gmasreview 截图目录。142 passed，292.52 秒，复用同角色 R1 未受影响的 M1 12 项，共覆盖 154 项。另独立钩子 6 项通过，5.25 秒。日志 /private/tmp/gmas5-review-r2.log。R1 四项发现已复验修复，独立确认额外 8 项失败不适用于 V1.4。复验期间额度中断，恢复后重新核对日志、版本及适用性，未将中断时间计为工时。前后候选指纹一致，git diff --check 通过，远端 main 收工仍为 ea275b57。

未获发布授权。真实账户迁移、Secrets、Yahoo、Actions、Pages、真机、生产回滚仍未执行。不得将隔离通过作为线上验收或资金操作依据。
