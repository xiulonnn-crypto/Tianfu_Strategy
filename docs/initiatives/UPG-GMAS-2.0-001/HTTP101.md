# 101 笔副本 · 1001 实际直连验收

2026-12-25 · 本地候选 2fca65d3af5c80429f521b5f19c4c5819aa7c7d1c188b91169a102196ae7d910。直连通过，补齐 [101 笔回放](REAL101.md) 未覆盖的服务路径。未批准实盘切换或发布。

隔离工程使用原 server.py、engines 与 js/main.js，GMAS_READ_ONLY=1。macOS 使用项目监听器 IP_BOUND_IF 绑定并核验 lo0，临时 WSGI 限定 127.0.0.1 来源和 Host 127.0.0.1:1001，禁止页面外联，响应 no-store。为避免第三方脚本访问真实数据，首页换用本地内嵌 Tailwind 和 Chart.js，未加载外部图标字体。未替换 fetch 或注入静态 API 响应。

ego-browser 2.3.1 实际导航 http://127.0.0.1:1001/。每端 25 个有网络传输的 API 资源，服务日志有对应 GET。五页均待内容加载再检查，页面宽度等于视口宽度，五项导航可见，无未捕获 JS 错误、无效数字和可见写入入口。截图在断言后遮数，隐藏图表、输入及交易明细。手机为模拟视口。

| 页面 | 1366×920 | 390×920 | 检查结果 |
|---|---|---|---|
|收益概览|[桌面](screenshots/http101/1366-returns.png)|[手机](screenshots/http101/390-returns.png)|卡片、三幅图表、GMAS 尚未开始和日期、全账户恢复|
|资产配置|[桌面](screenshots/http101/1366-allocation.png)|[手机](screenshots/http101/390-allocation.png)|当前持仓环、六行、定档后显示目标|
|交易历史|[桌面](screenshots/http101/1366-history.png)|[手机](screenshots/http101/390-history.png)|资金 28，默认 66，全选 101|
|模型信号|[桌面](screenshots/http101/1366-signals.png)|[手机](screenshots/http101/390-signals.png)|监控候选、无正式档、不可执行|
|策略复盘|[桌面](screenshots/http101/1366-review.png)|[手机](screenshots/http101/390-review.png)|实盘未开始，压测 12 行、旧版归档及家庭版回测图、切回实盘|

实际 HTTP 保护检查覆盖 13 个 POST 路由，空请求全部返回 405 和 read_only。错误 Host 和外部 Origin 返回 403。独立 Reviewer 直接 GET 根页与 9 个接口，全部 200 且 X-GMAS-Test 为 isolated101，复核只读标识、六周期、行情、空订单及未开始状态。双端浏览器由开发端运行。

收工关闭浏览器空间和服务，1001 无监听。6 份原件 SHA256 一致，101 笔交易、资金、模型及信号副本在服务期间未变。已移除本轮受限临时目录。本轮不查账、不回写、不提交、不发布。
