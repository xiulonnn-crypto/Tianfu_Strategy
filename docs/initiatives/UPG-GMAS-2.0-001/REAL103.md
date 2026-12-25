# GMAS 真实副本验收 · 2026-12-25

本地 2004c6a 加工作区。103 笔交易，28 笔资金。单执行者，ego-browser 双标签 1366×920 和 390×920，模拟手机。隔离 Flask 仅 GET，使用预览内的 Tailwind 和 Chart.js，未载入外部图标字体。原始三文件与副本收工逐字节一致。服务和空间已关闭。

截至 12 月 24 日，全账户 ready。使用相同行情及接口日期，另以持仓和现金逐日估值。六周期逐点 TWR 与卡片误差小于 0.000001 个百分点，区间盈亏与 MWRR 终值残差均小于 0.01 美元。未验证券商流水或行情源。两端均无页面横向溢出或 NaN、Infinity。截图遮盖数字、图及明细，部分标签也被遮数。

|页面|桌面|手机|结果|
|---|---|---|---|
|returns|[桌面](screenshots/real103/p1-returns.png)|[手机](screenshots/real103/p2-returns.png)|收益恢复，3 个可见画布|
|allocation|[桌面](screenshots/real103/p1-allocation.png)|[手机](screenshots/real103/p2-allocation.png)|六行，目标及偏离待定档|
|history|[桌面](screenshots/real103/p1-history.png)|[手机](screenshots/real103/p2-history.png)|默认 68，全选 103，另有资金 28|
|signals|[桌面](screenshots/real103/p1-signals.png)|[手机](screenshots/real103/p2-signals.png)|暂无正式定档|
|review|[桌面](screenshots/real103/p1-review.png)|[手机](screenshots/real103/p2-review.png)|数据待核实，尚无实盘期|

剩余问题包括复盘未区分尚未开始与数据异常，隔离页仍标本地全功能。2027-01-04 分界后有正式记录再验目标、漂移及实盘。M7-11 暂停。未提交发布。
