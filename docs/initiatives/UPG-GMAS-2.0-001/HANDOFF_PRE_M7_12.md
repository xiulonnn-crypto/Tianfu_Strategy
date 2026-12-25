# 天府 v2.0 GMAS · 项目交接

## 1. 任务与基线

UPG-GMAS-2.0-001 · V1.4 · 2026-12-23。文档及 M1～5 本地 DONE。工作分支 main，调研基线 2004c6a3617856c89f556bda9f51fbce4e55dd8c。保留原有未跟踪研究目录及 v1.3.1 说明书。

## 2. 需求与授权

[需求基线](docs/initiatives/UPG-GMAS-2.0-001/CHANGE_SPEC.md) · [数学规格](docs/initiatives/UPG-GMAS-2.0-001/STRATEGY_SPEC.md) · [技术设计](docs/initiatives/UPG-GMAS-2.0-001/TECHNICAL_DESIGN.md)

授权入口为原对话 V1.4 及各阶段用户指令，本文件不授予权限。

## 3. 完成与证据

唯一家庭稳健版。数学、研究资料定位与原版差异见策略规格及 M1 校准。禁止复制私有评估内容到公开文件。

执行 ID GMAS-DOC-20261223-01，角色 Codex 文档整理，开发耗时 0 分钟，文档工作约 6 分钟 ESTIMATED（本机 UTC 时间差）。输入与输出 Token 合计 UNKNOWN，人工时间 UNKNOWN。结果为本地文档，无超支。

## 4. 剩余与阻塞

[验收清单](docs/initiatives/UPG-GMAS-2.0-001/ACCEPTANCE_CHECKLIST.md) · [切换与回滚](docs/initiatives/UPG-GMAS-2.0-001/MIGRATION_ROLLBACK.md)

[校准与验收证据](docs/initiatives/UPG-GMAS-2.0-001/M1_CALIBRATION.md) · [原版对账](docs/initiatives/UPG-GMAS-2.0-001/M1_ORIGINAL.json)

M1～M5 沿用固定规则，仅隔离验收。候选 cfa7205a，12 项独立复验通过。12-18 BRK 同日缺失按给定健康条件验算。

执行 GMAS-M1-20261223-DEV /root，约 11 分钟 ESTIMATED（本机时钟），完成。GMAS-M1-20261223-R1 /root/review 初审约 1 分钟 ESTIMATED，FAIL 费后超限。R2 同角色约 0.5 分钟 ESTIMATED，修复后 PASS。Token 输入输出及人工时间均 UNKNOWN，无已知超预算。

### GMAS-M2 · 2026-12-24

[M2 验收与复现](docs/initiatives/UPG-GMAS-2.0-001/M2_ACCEPTANCE.md)。候选 77066425，隔离 47 文件，已核对 1001 版本。

GMAS-M2-DEV /root 开发约 30 分钟 ESTIMATED（本机文件时间及执行时钟），108 passed。GMAS-M2-R1 /root/m2review 初审约 1 分钟 ESTIMATED，FAIL（字段投影、批次和窗口）。GMAS-M2-R2 同角色复验约 1.5 分钟 ESTIMATED，108 passed，L3 TARGETED PASS。Token 输入输出及人工时间 UNKNOWN，无已知超预算。保留 LibreSSL 兼容性警告，真实 Yahoo 连通性未测。

### GMAS-M3

GMAS-012/013 及 011 页面。

初审 f4699446 FAIL，修复纯现金响应、行情缺项和报价到期，详见 [M3 验收](docs/initiatives/UPG-GMAS-2.0-001/M3_ACCEPTANCE.md)。1001 绑定权限拒绝，未启动实服务。

45821a11 开发 112 passed，L3 独立 R2 PASS（40+72，Chrome 中断后补跑）。GMAS-M3-DEV /root 22.64 分钟，净 115.3k，Cache Read 6.78M。GMAS-M3-R1/R2 /root/m3review 初审 FAIL、复验 PASS，合计 11.22 分钟，净 35.6k，Cache Read 3.97M。两个 Guardian 净 63.3k/41.6k，缓存 535.5k/199.5k。来源 Codex rollout token_count 收口前实测，角色时间有重叠。人工 UNKNOWN，无硬预算，缓存分析见报告。

### GMAS-M4 · 本地 DONE

用户本轮授权沿用固定版本，限隔离开发及独立验收，不改真实账户、提交、推送或发布。另批准短停恢复项目服务。远端 d589c598，详见 [M4 验收](docs/initiatives/UPG-GMAS-2.0-001/M4_ACCEPTANCE.md)。隔离副本 1001 两项 GET 200，项目服务已恢复。候选 858182ae 初审发现 BRK-B 别名问题。

817cc465 修复别名、交错流唯一根和 M3 映射。GMAS-M4-DEV /root 开发 146 passed，约 22 分钟 ESTIMATED；/root/m4audit R1 FAIL、R2 独立 PASS，134 重跑加 12 复用，约 4.5/3.5 分钟 ESTIMATED。来源时钟及日志。ledger2 净 27069、缓存 1226390，其他 Token 及人工 UNKNOWN。各角色、初次中断及证据见 M4 报告。最终项目服务 PID 4483，未用真实数据测试。

### GMAS-M5 · 本地 DONE

用户当轮授权 V1.4 M5 双模式同步、整体独立验收与回滚，沿用上述固定版本，限合成数据，不修改真实账户，不提交、推送、发布。远端 HEAD ea275b5723ba5fab758060b2bc4e0d3656b6ae64，未整合。见 [M5 验收与复现](docs/initiatives/UPG-GMAS-2.0-001/M5_ACCEPTANCE.md)。R1 ccbb9dd7 FAIL，修复跨月、旧目标字段、异版缓存及站名，R2 8028a941。另有旧契约 8 项失败，详见报告。

GMAS-M5-DEV /root 约 14 分钟、GMAS-M5-DRILL /root/drill 约 3 分钟，开发 154 通过，另钩子 6 通过。GMAS-M5-R1 /root/m5review 约 4.2 分钟 FAIL，R2 同角色约 8.3 分钟，142 重跑加 M1 12 复用，另钩子 6 项，L3 FULL 隔离 PASS。均为 ESTIMATED，来自时钟与日志，角色重叠，排除额度中断。Token 输入输出、Cache Read 和人工时间 UNKNOWN，无硬预算。远端收工复核一致。


### GMAS-M6 · 上线 BLOCKED

[M6 验收](docs/initiatives/UPG-GMAS-2.0-001/M6_ACCEPTANCE.md)。用户本轮批准只读审计、行情、修复、隔离整合及独立审查。远端 ea275b57。最终 0fd0b00b4a8557c1b7395b2e4f10af89ed835d8ebd8d35bfd522450268eb3ed1。GMAS-M6-DEV /root 约 10 分钟，GMAS-M6-R1/R2 /root/release 约 4 分钟，时钟 ESTIMATED，重叠，Token、人工 UNKNOWN，无硬预算。初审缺期 FAIL，修复后双方各 258 PASS。真实对账 FAIL，历史隐私风险，未提交推送。

[M7-02](docs/initiatives/UPG-GMAS-2.0-001/M7_02.md) 恢复公开。M7-03 回读 Pages 公开，历史敏感记录可访问，真实对账保留。

[M7-05](docs/initiatives/UPG-GMAS-2.0-001/M7_05.md) 本轮授权本地脱敏。ee593590 DEV /root、R1 /root/privacy 各114 PASS。时钟估算6/1.7分钟，rollout净73/28k，缓存3.94/1.77M，人工UNKNOWN，未超预计。

[M7-06](docs/initiatives/UPG-GMAS-2.0-001/M7_06.md) 隔离演练 daf06eee。DEV /root 6、R1–3 /root/audit706 2.5 分钟估算，Token/人工 UNKNOWN。

## 5. NEXT_ACTION

M7-05/06 本地 DONE。保持公开，正式清理与上线 BLOCKED，待另批。
