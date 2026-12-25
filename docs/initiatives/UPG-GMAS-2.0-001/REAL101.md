# GMAS V2.0 · 101 笔隔离复验 · 2026-12-25

本地候选 2fca65d3…d910 未改代码。用户确认按原文件从 1 起编号，仅在副本排除 87、89，原 93–96 的两组卖出与买入保留。其余字段和顺序不变。原件仍为 103 笔，未将副本用于正常入口、模拟预览或发布。未追查其他流水。

截至 12 月 24 日，副本现金为正，配置环恢复。独立 Reviewer 复核筛选、持仓、金额、比例与逐行取整合计。六周期逐点 TWR 和 QQQ 误差小于 0.000001 个百分点，MWRR 终值残差及盈亏误差小于 0.01 美元。配置逐行取整与未舍入净值差小于 0.02 美元。

隔离 Flask 测试客户端验证全部 POST 拒绝。开发端使用 ego-browser 2.3.1 在真实响应离线回放中等待内容就绪，双端无横向溢出、未捕获错误、无效数字或可见写入口。截图统一遮数、隐藏图表及流水。未重测 1001 直连。独立 Reviewer 复核数据和接口，未重复浏览器检查。

| 页面 | 桌面 1366×920 | 手机 390×920 | 结果 |
|---|---|---|---|
| 收益概览 | [桌面](screenshots/real101/1366-returns.png) | [手机](screenshots/real101/390-returns.png) | 六周期 ready |
| 资产配置 | [桌面](screenshots/real101/1366-allocation.png) | [手机](screenshots/real101/390-allocation.png) | 六行，当前持仓环可绘制，正式目标待定档 |
| 交易历史 | [桌面](screenshots/real101/1366-history.png) | [手机](screenshots/real101/390-history.png) | 资金 28，默认 66，全选 101 |
| 模型信号 | [桌面](screenshots/real101/1366-signals.png) | [手机](screenshots/real101/390-signals.png) | 行情正常，暂无正式档，买卖单为空 |
| 策略复盘 | [桌面](screenshots/real101/1366-review.png) | [手机](screenshots/real101/390-review.png) | 实盘尚未开始，压测恢复 7 个情景和 5 组路径分布 |

副本复验通过，不构成正式切换或生产批准。未改变正式分界日和策略。上轮证据见[切换验收](CUTOVER_ACCEPTANCE.md)。六份原件 SHA256 未变，浏览器空间关闭，本轮临时副本及响应已清理。
