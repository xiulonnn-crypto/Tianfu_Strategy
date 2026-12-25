// GMAS review and read-only archive. Never render a previous period's late response.
    var __lazyLoaded = { signals: false, review: false };
    let gmReviewMode = 'live', gmRequest = 0, gmFamilyChart;
    const gmLive = document.getElementById('reviewLivePanel');
    gmLive.firstElementChild.style.flexWrap='wrap';
    while (gmLive.childElementCount > 1) gmLive.lastElementChild.remove();
    gmLive.insertAdjacentHTML('beforeend','<div id="gmReview"></div>');
    gmLive.insertAdjacentHTML('afterend','<div class="hidden" id="gmFamily"></div>');
    const gmStress = document.getElementById('reviewStressPanel');
    gmStress.replaceChildren();
    const grEscape = value => String(value ?? '—').replace(/[&<>"']/g,
      c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const grPct = n => Number.isFinite(n) ? n.toFixed(2)+'%' : '—';
    const grCard = (title,content) => '<div class="rounded-xl bg-white p-4 mb-4 text-sm shadow-sm">'+
      '<h3 class="font-semibold mb-3" style="color:var(--deep-purple)">'+grEscape(title)+'</h3>'+content+'</div>';
    const grTiles = rows => '<div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">'+rows.map(([k,v])=>
      '<div class="rounded-xl bg-white p-3 shadow-sm"><div class="text-xs text-slate-500">'+grEscape(k)+
      '</div><div class="mt-1 font-semibold" style="color:var(--deep-purple);overflow-wrap:anywhere">'+grEscape(v)+'</div></div>').join('')+'</div>';
    function grTable(head,rows) {
      if (!rows.length) return '<p class="text-slate-500">暂无记录</p>';
      return '<div style="overflow:auto;max-height:340px"><table class="w-full text-sm whitespace-nowrap">'+
        '<thead style="position:sticky;top:0;background:#f4f2fa"><tr>'+head.map(k=>'<th class="p-2 text-left">'+grEscape(k)+'</th>').join('')+
        '</tr></thead><tbody>'+rows.map(row=>'<tr class="border-b">'+row.map(v=>'<td class="p-2">'+grEscape(v)+'</td>').join('')+
        '</tr>').join('')+'</tbody></table></div>';
    }
    function accountReviewTiles(r, live) {
      const valid = (!r?.status || r.status === 'ready') && !r?.reason
        && Number.isFinite(r?.real_twr) && r.real_twr >= -100
        && (r.real_mwrr == null || Number.isFinite(r.real_mwrr));
      if (!valid) return [['账户收益','数据待核实']];
      const rows = [['账户 TWR',grPct(r.real_twr)],['账户 MWRR',grPct(r.real_mwrr)]];
      if (live) rows.push(['跟踪差',Number.isFinite(r.tracking_gap) ? r.tracking_gap.toFixed(2) : '—']);
      if (!window.__isCloudMode && [r.nav,r.net_flow,r.pnl].every(Number.isFinite)) {
        rows.push(['期末净值',_usd(r.nav)],['区间净入金',_usd(r.net_flow)],['区间盈亏',_usd(r.pnl)]);
      }
      return rows;
    }

    async function refreshLedgerViews() {
      _analysisOpenSymbol = null;
      _analysisTradeData = null;
      document.getElementById('assetAnalysisPanel')?.classList.add('hidden');
      const period = document.querySelector('.review-period-active')?.dataset.rp || 'all';
      await Promise.all([
        loadFundRecords(), loadTrades(), loadTradeSummary(), loadReturnsOverview(),
        loadAllocation(), loadSignals(),
        gmReviewMode === 'stress' ? loadStressTest() : loadStrategyReview(period)
      ]);
    }

    async function loadStrategyReview(period='all') {
      if (!['live','archive'].includes(gmReviewMode)) return;
      const n=++gmRequest, panel=document.getElementById('gmReview');
      panel.textContent='读取复盘数据…';
      try {
        if (gmReviewMode==='archive') {
          const [meta,hist,res,rev]=await Promise.all(['meta','signal-history','reserve','review?period='+period]
            .map(key=>apiGet('/api/archive/v131/'+key)));
          if (n!==gmRequest) return;
          panel.innerHTML=grCard('v1.3.1 只读归档 · 截至 '+(meta?.cutoff||'未知'),
            (meta?.source==='frozen'?'冻结副本':'依据截止日前记录推导')+(meta?.complete?'':' · 归档不完整，缺项不补写')+
            '<p class="mt-2">周期仅影响收益。备弹池和投弹次数为截止日累计，信号按日期倒序。</p>')+
            grTiles([...accountReviewTiles(rev, false),
              ['投弹笔数',res?.count],['备弹池已用',grPct(res?.pct)],['备弹池余额',_usd(res?.reserve_pool)]])+
            grCard('信号时间线',grTable(['日期','来源','S','倍率 M','风险 RR','VIX','投弹信号'],
              (hist?.entries||[]).slice().reverse().map(r=>[r.date,({recorded:'原始',reconstructed:'补算',derived:'推导'})[r.source]||'来源未知',
                r.S,r.signal_M??r.M,r.RR,r.vix,grPct(r.bomb_signal_pct)])))+
            grCard('v1.3.1 静态回测','旧版曲线按汇总收益缩放，非账户日度 TWR。');
          return;
        }
        const r=await apiGet('/api/gmas/review?period='+period);
        if (n!==gmRequest) return;
        if (!r || r.status!=='ready') {
          panel.textContent=r?.not_started===true ? 'GMAS 实盘尚未开始 · 预计启用日期 '+r.start : '数据待核实 · 暂无有效的 GMAS 实盘复盘数据。';
          return;
        }
        const names={cash_fill:'增量补缺',initial_transition:'首次切换',gear_change:'换挡',exit:'退出',hold:'死区内',drift:'越界'};
        const states={completed:'完成',partial:'部分',deferred:'顺延',exception:'异常',skipped:'跳过'};
        panel.innerHTML=grCard('GMAS 实盘 · '+r.start+' 至 '+r.end,
          (r.waiting_confirmation?'等待正式定档 · ':'')+'跟踪差为账户 TWR 减理论组合回报（百分点）。理论组合用执行日收盘价、碎股与单边 5bp 模拟，缺行情不比较。')+
          grTiles([...accountReviewTiles(r, true),
            ['执行纪律',r.discipline_score==null?'未知':grPct(r.discipline_score)],['换挡次数',r.switches],
            ['执行批次',r.batches],['死区免交易率',grPct(r.hold_pct)],['平均漂移',grPct(r.avg_drift==null?null:100*r.avg_drift)],
            ...['定投','投弹','再平衡'].map(k=>[k+'笔数',r.counts?.[k]]),['未关联交易',r.unlinked],['费用',_usd(r.fees)]])+
          grCard('执行依据','有效决策中命中死区的比例为免交易率。已完成或按死区跳过的次数占应核对次数的比例为执行纪律。缺少执行证据时为未知。未关联交易需逐笔核对是否计划外。')+
          (window.__isCloudMode?'':grCard('正式档位与执行',grTable(['执行日','档位','决策','漂移','执行','关联记录'],
            (r.snapshots||[]).map(s=>[s.date,(s.previous||'—')+' → '+s.gear,names[s.reason]||'未知',
              grPct(s.drift==null?null:s.drift*100),states[s.status]||'未知',Object.keys(s.refs).map(i=>'#'+i).join(' ')||'—'])))+
            grCard('成交归因',grTable(['记录','日期','标的','方向','类型','佣金','执行批次'],(r.records||[]).map(t=>
              ['#'+t.index,t.date,t.symbol,t.action,t.type,_usd(t.commission),t.batch_id||'未关联']))));
      } catch(e) { if(n===gmRequest) panel.textContent='无法加载复盘。'; }
    }

    async function loadStressTest() {
      const n=++gmRequest;
      gmStress.textContent='加载联合路径…';
      const d=await apiGet('/api/gmas/stress-test');
      if (n!==gmRequest) return;
      if (d?.status!=='ready') {
        gmStress.textContent='数据待核实 · 暂无可用压测。请检查现金、持仓和五资产收盘行情。';
        return;
      }
      const keys=['current','G1','G2','G3','G4'],labels=['当前持仓','G1','G2','G3','G4'];
      gmStress.innerHTML=grCard('固定持仓情景 · '+d.as_of,
        '计入现金，期间不动态调仓。情景中 QLD 按每日纳指变动的两倍逐日复合。蒙特卡洛使用五资产实际复权日收益，按同步 5 日区块抽样。'+
        '<p class="mt-2">期限 30 个交易日 · 2,000 条路径 · 种子 20270104。尾损为最低 5% 路径的平均收益。</p>')+
        grCard('情景收益',grTable(['情景',...labels],Object.entries(d.scenarios).map(([k,v])=>[k,...keys.map(p=>grPct(v[p]))])))+
        grCard('联合路径分布',grTable(['组合','P05','中位数','P95','亏损概率','回撤 P05','尾损'],keys.map((p,i)=>
          [labels[i],...['p05','p50','p95','loss','dd05','tail'].map(k=>grPct(d.percentiles[p][k]))])));
    }
    window.__loadStressTest=loadStressTest;

    async function gmFamily() {
      const panel=document.getElementById('gmFamily');
      const n=++gmRequest;
      panel.textContent='加载家庭版回测…';
      try {
        const [summary,nav,signals,weights,trades]=await Promise.all(['summary','nav','signals','weights','trades'].map(async k=>{
          const res=await fetch(backtestBasePath().replace('v1.3.1-','gmas-20y-')+k+'.json');
          if(!res.ok) throw Error();
          return res.json();
        }));
        if (n!==gmRequest) return;
        const d=summary.data;
        const render=recurring=>{
          const key=recurring?'recurring':'data',data=summary[key]||d.recurring, metrics=data.metrics,rows=nav[key];
          const fmt=a=>a.map(x=>x.join(' · ')).join('，');
          const weightsByDate=new Map(weights[key].map(w=>[w.date,w]));
          panel.innerHTML=grCard('家庭稳健版 · '+summary.start+' 至 '+summary.end,
            '<label>现金流 <select id="gmFlow" class="rounded border p-2"><option>一次性投入</option><option>持续入金</option></select></label>'+
            '<p class="mt-2">模拟初始资金 '+grEscape(d.initial)+' 美元，每月追加 '+grEscape(data.monthly)+' 美元，整股交易，单边 '+(d.one_way_fee*10000)+'bp。首次有效月末后的下个开盘建仓，缺信号维持原仓。</p>')+
            grTiles([['年化收益',grPct(metrics.cagr*100)],['最大回撤',grPct(metrics.max_drawdown*100)],
              ['年化波动',grPct(metrics.volatility*100)],['调仓次数',trades[key].length]])+
            grCard('归一化净值 · TWR','<div style="height:300px"><canvas id="gmFamilyChart"></canvas></div>')+
            grCard('代理区间','QQQM · '+grEscape(fmt(d.audit.qqqm))+'<br>BOXX · '+grEscape(fmt(d.audit.boxx))+
              '<br>信用因子早期使用 LQD/IEF。HYG 20 / 63 / 99 日窗口启用日 '+grEscape([d.audit.hyg_20,d.audit.hyg_63,d.audit.hyg_99].join(' / ')))+
            grCard('月末实际权重',grTable(['月末','信号',...d.assets,'现金'],signals[key].slice().reverse().map(s=>{
              const w=weightsByDate.get(s.date);return [s.date,s.gear||'缺值',...[...w.actual,w.cash].map(x=>grPct(100*x))];
            })))+grCard('模拟调仓 · 以初始本金为单位',grTable(['日期','信号日','原因','卖出','买入','成本'],
              trades[key].slice().reverse().map(t=>[t.date,t.signal,t.reason,...[t.sell,t.buy,t.fee].map(x=>x.toFixed(5))])));
          const select=document.getElementById('gmFlow');
          select.selectedIndex=Number(recurring);
          select.onchange=()=>render(select.selectedIndex===1);
          if(gmFamilyChart) gmFamilyChart.destroy();
          if(typeof Chart==='undefined') {document.getElementById('gmFamilyChart').parentNode.textContent='图表组件暂不可用';return;}
          gmFamilyChart=new Chart(document.getElementById('gmFamilyChart'),{type:'line',data:{labels:rows.map(r=>r.date),
            datasets:['nav','QQQ','QLD'].filter(k=>rows.every(r=>Number.isFinite(r[k]))).map((k,i)=>({
              label:k==='nav'?'家庭稳健版':k,borderColor:['#4A3D7C','#108b85','#cb8523'][i],borderWidth:1.5,pointRadius:0,data:rows.map(r=>r[k])}))},
            options:{animation:false,maintainAspectRatio:false,interaction:{intersect:false,mode:'index'},scales:{x:{ticks:{maxTicksLimit:6}}}}});
        };
        render(false);
      } catch(e) { if(n===gmRequest) panel.textContent='家庭版回测数据不可用。'; }
    }

    // ========== 历史回测（静态 JSON：data/backtest/v1.3.1-*.json）==========
    var __backtestState = {
      period: '10y',
      cache: {},
      navRange: 'all',
      navScale: 'linear',
      navView: 'nav',
      page: 1,
      pageSize: 50,
      lastTrades: null,
      lastSummary: null,
      lastNav: null
    };
    var chartBacktestNav = null;
    var chartBacktestDrawdown = null;

    function _backtestUsd(v) {
      if (v == null || isNaN(v)) return '—';
      var abs = Math.abs(Number(v));
      return (Number(v) >= 0 ? '+$' : '-$') + abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    function _btMoneyAlways(v) {
      if (v == null || isNaN(v)) return '—';
      return '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    function _backtestDailyReturns(navRows) {
      if (!navRows || navRows.length < 2) return [];
      var rets = [];
      for (var i = 1; i < navRows.length; i++) {
        var a = navRows[i - 1].nav, b = navRows[i].nav;
        if (a == null || b == null || !(a > 0)) continue;
        rets.push(b / a - 1.0);
      }
      return rets;
    }
    function _backtestSortinoFromNav(navRows) {
      var rets = _backtestDailyReturns(navRows);
      if (!rets.length) return null;
      var mar = 0.0;
      var dn = 0.0;
      var nObs = rets.length;
      for (var i = 0; i < rets.length; i++) {
        var dd = Math.min(0.0, rets[i] - mar);
        dn += dd * dd;
      }
      var ddev = Math.sqrt(dn / nObs) * Math.sqrt(252);
      if (!ddev || ddev <= 1e-12 || !isFinite(ddev)) return null;
      var prod = 1.0;
      for (var j = 0; j < rets.length; j++) prod *= (1.0 + rets[j]);
      var years = Math.max(rets.length / 252.0, 1e-6);
      var annRet = Math.pow(Math.max(prod, 1e-18), 1.0 / years) - 1.0;
      return annRet / ddev;
    }
    function _backtestCalmarFromSummary(m) {
      if (!m || m.cagr_pct == null || m.max_drawdown_pct == null) return null;
      var dd = Number(m.max_drawdown_pct);
      if (!(dd > 1e-6)) return null;
      return Number(m.cagr_pct) / dd;
    }
    function backtestBasePath() {
      /* 使用 origin + 当前文档目录，避免 #hash 或 /index.html 等形态下 ./data 解析到错误路径 */
      try {
        var origin = window.location.origin;
        var path = window.location.pathname || '/';
        if (!origin || origin === 'null') return './data/backtest/v1.3.1-';
        var seg = (path.split('/').pop() || '');
        if (/\.[^./]+$/.test(seg)) path = path.replace(/\/[^/]+$/, '/');
        else if (!path.endsWith('/')) path += '/';
        if (!path.startsWith('/')) path = '/' + path;
        return origin + path + 'data/backtest/v1.3.1-';
      } catch (e) {
        return './data/backtest/v1.3.1-';
      }
    }
    function downsampleBacktestSeries(labels, data, maxPts) {
      if (!labels || labels.length <= maxPts) return { labels: labels, data: data };
      var step = Math.ceil(labels.length / maxPts);
      var nl = [];
      var nd = [];
      for (var i = 0; i < labels.length; i += step) {
        nl.push(labels[i]);
        nd.push(data[i]);
      }
      if (nl[nl.length - 1] !== labels[labels.length - 1]) {
        nl.push(labels[labels.length - 1]);
        nd.push(data[data.length - 1]);
      }
      return { labels: nl, data: nd };
    }
    function downsampleBacktestMulti(labels, seriesArrays, maxPts) {
      if (!labels || !seriesArrays || !seriesArrays.length) return { labels: labels || [], series: seriesArrays || [] };
      if (labels.length <= maxPts) {
        return { labels: labels, series: seriesArrays.map(function (a) { return a.slice(); }) };
      }
      var step = Math.ceil(labels.length / maxPts);
      var nl = [];
      var ns = seriesArrays.map(function () { return []; });
      for (var i = 0; i < labels.length; i += step) {
        nl.push(labels[i]);
        for (var j = 0; j < seriesArrays.length; j++) {
          ns[j].push(seriesArrays[j][i]);
        }
      }
      if (nl[nl.length - 1] !== labels[labels.length - 1]) {
        nl.push(labels[labels.length - 1]);
        for (var j = 0; j < seriesArrays.length; j++) {
          ns[j].push(seriesArrays[j][seriesArrays[j].length - 1]);
        }
      }
      return { labels: nl, series: ns };
    }
    function filterBacktestNavByRange(navRows, rangeKey) {
      if (!navRows || !navRows.length || rangeKey === 'all') return navRows;
      var last = navRows[navRows.length - 1].date;
      var end = new Date(last + 'T12:00:00');
      var years = rangeKey === '5y' ? 5 : 1;
      var start = new Date(end);
      start.setFullYear(start.getFullYear() - years);
      var startStr = start.toISOString().slice(0, 10);
      return navRows.filter(function (r) { return r.date >= startStr; });
    }
    async function loadBacktestBundle(period) {
      if (__backtestState.cache[period]) return __backtestState.cache[period];
      var base = backtestBasePath() + period;
      var fetchOpts = { cache: 'no-store' };
      var res = await Promise.all([
        fetch(base + '-summary.json', fetchOpts).then(function (r) {
          if (!r.ok) throw new Error('summary HTTP ' + r.status);
          return r.json();
        }),
        fetch(base + '-nav.json', fetchOpts).then(function (r) {
          if (!r.ok) throw new Error('nav HTTP ' + r.status);
          return r.json();
        }),
        fetch(base + '-trades.json', fetchOpts).then(function (r) {
          if (!r.ok) throw new Error('trades HTTP ' + r.status);
          return r.json();
        })
      ]);
      if (!Array.isArray(res[1])) throw new Error('nav 非数组');
      if (!Array.isArray(res[2])) throw new Error('trades 非数组');
      __backtestState.cache[period] = { summary: res[0], nav: res[1], trades: res[2] };
      return __backtestState.cache[period];
    }
    function applyBacktestQueryParam() {
      try {
        var q = new URLSearchParams(window.location.search).get('bt');
        if (q === '10y' || q === '20y' || q === '30y') {
          __backtestState.period = q;
          document.querySelectorAll('.backtest-period-btn').forEach(function (b) {
            var on = b.getAttribute('data-bt-period') === q;
            b.style.background = on ? 'var(--deep-purple)' : '#fff';
            b.style.color = on ? '#fff' : 'var(--deep-purple)';
          });
        }
      } catch (e) {}
    }
    window.__reviewSubTab = function (mode, skipHash) {
      var live = document.getElementById('reviewLivePanel');
      var bt = document.getElementById('reviewBacktestPanel');
      var stress = document.getElementById('reviewStressPanel');
      document.querySelectorAll('.review-main-tab').forEach(function (t) {
        var m = t.getAttribute('data-review-main');
        var on = m === mode;
        t.classList.toggle('tab-active', on);
        t.classList.toggle('text-slate-600', !on);
        t.style.color = on ? 'var(--deep-purple)' : '';
      });
      const archive = mode === 'archive';
      live.classList.toggle('hidden', !['live','archive'].includes(mode));
      bt.classList.toggle('hidden', !archive);
      stress.classList.toggle('hidden', mode !== 'stress');
      document.getElementById('gmFamily').classList.toggle('hidden',mode !== 'backtest');
      gmReviewMode = mode;
      if (archive || mode === 'live') {
        loadStrategyReview(document.querySelector('.review-period-active')?.dataset.rp || 'all');
      }
      if (archive) {
        applyBacktestQueryParam();
        window.__renderBacktestPanel();
      }
      if (mode === 'stress') loadStressTest();
      if (mode === 'backtest') gmFamily();
      if (!skipHash && window.__updateRouteHash) {
        window.__updateRouteHash('review', mode);
      }
    };
    window.__renderBacktestPanel = async function () {
      var period = __backtestState.period;
      var ph = document.getElementById('chartBacktestNavPlaceholder');
      var phd = document.getElementById('chartBacktestDrawdownPlaceholder');
      if (ph) { ph.style.display = 'flex'; ph.textContent = '加载中…'; }
      if (phd) { phd.style.display = 'flex'; phd.textContent = '加载中…'; }
      try {
        var bundle = await loadBacktestBundle(period);
        if (period!==__backtestState.period) return;
        __backtestState.lastTrades = bundle.trades;
        __backtestState.lastSummary = bundle.summary;
        __backtestState.lastNav = bundle.nav;
        renderBacktestMeta(bundle.summary);
        renderBacktestCoreCards(bundle.summary);
        renderBacktestSubCards(bundle.summary);
        renderBacktestTop3Block(bundle.summary.top_drawdowns);
        __backtestState.page = 1;
        renderBacktestTradesPage();
        buildBacktestCharts(bundle.nav, bundle.summary);
        if (ph) ph.style.display = 'none';
        if (phd) phd.style.display = 'none';
      } catch (err) {
        if (period!==__backtestState.period) return;
        var hint = '加载失败：请确认 data/backtest 下存在 v1.3.1-*-{summary,nav,trades}.json；'
          + '本地请使用本仓库内 python3 server.py（含 /data/backtest/ 路由）并 Ctrl+C 后重启。';
        var detail = (err && err.message) ? (' (' + String(err.message) + ')') : '';
        if (ph) {
          ph.textContent = hint + detail;
          ph.style.display = 'flex';
        }
        if (phd) phd.style.display = 'flex';
      }
    };
    function renderBacktestMeta(summary) {
      var syms = (summary.symbols || []).join(' · ');
      var metaSub = document.getElementById('backtestMetaSub');
      var rows = summary.nav_rows != null ? summary.nav_rows : '—';
      if (metaSub) {
        metaSub.innerHTML = '标的：' + syms + '<br/>'
          + '区间：' + (summary.start_date || '') + ' → ' + (summary.end_date || '') + '（' + rows + ' 个交易日）<br/>'
          + '初始 ' + _btMoneyAlways(summary.initial_capital)
          + ' · 最终 ' + _btMoneyAlways((summary.metrics || {}).final_capital)
          + ' · 手续费 '
          + (summary.commission_rate != null ? (summary.commission_rate * 100).toFixed(2) + '%' : '—')
          + ' · 滑点 ' + (summary.slippage_bps != null ? summary.slippage_bps + ' bps' : '—');
      }
    }
    function backtestBenchmarkLabel(summary) {
      var bm = summary && summary.benchmark;
      return (bm && bm.label) || 'QQQ';
    }
    function renderBacktestCoreCards(summary) {
      var m = summary.metrics || {};
      var el = document.getElementById('backtestCoreCards');
      if (!el) return;
      var cards = [
        { label: '累积收益', val: formatPct(m.cumulative_return_pct), color: (m.cumulative_return_pct >= 0) ? '#2d8a5e' : '#D64545' },
        { label: '年化收益', val: formatPct(m.cagr_pct), color: (m.cagr_pct >= 0) ? '#2d8a5e' : '#D64545' },
        { label: '最大回撤', val: m.max_drawdown_pct != null ? ('−' + m.max_drawdown_pct + '%') : '--', color: '#D64545' },
        { label: '夏普比率', val: m.sharpe != null ? String(m.sharpe) : '--', color: 'var(--deep-purple)' }
      ];
      el.innerHTML = cards.map(function (c) {
        return '<div class="returns-card rounded-xl p-4" style="background:#fff;box-shadow:0 2px 12px rgba(74,61,124,0.06);">'
          + '<div class="text-xs" style="color:var(--benchmark-gray);">' + c.label + '</div>'
          + '<div class="text-xl font-bold mt-1" style="color:' + c.color + ';">' + c.val + '</div></div>';
      }).join('');
    }
    function renderBacktestSubCards(summary) {
      var m = summary.metrics || {};
      var el = document.getElementById('backtestSubCards');
      if (!el) return;
      var ab = (m.alpha_pct != null ? m.alpha_pct : '—') + ' / ' + (m.beta != null ? m.beta : '—');
      var sortino = _backtestSortinoFromNav(__backtestState.lastNav);
      var calmar = _backtestCalmarFromSummary(m);
      var items = [
        { label: '胜率', val: m.win_rate_pct != null ? (Number(m.win_rate_pct).toFixed(2) + '%') : '--' },
        { label: '盈亏比', val: m.profit_loss_ratio != null ? String(m.profit_loss_ratio) : '--' },
        { label: '交易次数', val: m.trade_count != null ? String(m.trade_count) : '--' },
        { label: 'Alpha / Beta', val: ab },
        { label: 'Sortino', val: sortino != null && isFinite(sortino) ? sortino.toFixed(3) : '--' },
        { label: 'Calmar', val: calmar != null && isFinite(calmar) ? calmar.toFixed(3) : '--' }
      ];
      el.innerHTML = items.map(function (c) {
        return '<div class="rounded-xl p-3" style="background:var(--light-purple-bg);">'
          + '<div class="text-xs" style="color:var(--benchmark-gray);">' + c.label + '</div>'
          + '<div class="text-lg font-semibold mt-1" style="color:#2d2a3e;">' + c.val + '</div></div>';
      }).join('');
    }
    function renderBacktestTop3Block(top3) {
      var el = document.getElementById('backtestTop3DrawdownList');
      if (!el) return;
      if (!top3 || !top3.length) {
        el.innerHTML = '<p class="text-sm col-span-full" style="color:var(--benchmark-gray);">无明显回撤段</p>';
        return;
      }
      el.innerHTML = top3.map(function (d, i) {
        var recStr = d.recovery_date ? d.recovery_date : '<span style="color:var(--down-red);">未恢复</span>';
        var recDays = d.recovery_days != null ? d.recovery_days + '天' : '—';
        return '<div class="rounded-xl p-4 priority-high" style="background:#fff;box-shadow:0 2px 12px rgba(214,69,69,0.08);">'
          + '<div class="text-sm font-medium" style="color:var(--down-red);">#' + (i + 1) + '  −' + d.drawdown_pct + '%</div>'
          + '<div class="text-xs mt-1" style="color:var(--benchmark-gray);">峰值 → 谷底：' + (d.peak_date || '') + ' → ' + (d.trough_date || '') + '</div>'
          + '<div class="text-xs" style="color:var(--benchmark-gray);">Duration：' + (d.duration_days != null ? d.duration_days + '天' : '—') + '</div>'
          + '<div class="text-xs" style="color:var(--benchmark-gray);">Recovery：' + recDays + '（' + recStr + '）</div>'
          + '</div>';
      }).join('');
    }
    function renderBacktestTradesPage() {
      var trades = __backtestState.lastTrades || [];
      var page = __backtestState.page;
      var size = __backtestState.pageSize;
      var total = trades.length;
      var start = (page - 1) * size;
      var slice = trades.slice(start, start + size);
      var tb = document.getElementById('backtestTradesBody');
      var info = document.getElementById('backtestTradesPageInfo');
      if (info) {
        info.textContent = total ? ('第 ' + page + ' / ' + Math.ceil(total / size) + ' 页 · 共 ' + total + ' 条') : '无数据';
      }
      var prev = document.getElementById('backtestTradesPrev');
      var next = document.getElementById('backtestTradesNext');
      if (prev) prev.disabled = page <= 1;
      if (next) next.disabled = start + size >= total;
      if (!tb) return;
      tb.innerHTML = slice.map(function (t) {
        var sideZh = t.side === 'SELL' ? '卖出' : (t.side === 'BUY' ? '买入' : t.side);
        var pnl = t.pnl == null ? '—' : _backtestUsd(t.pnl);
        return '<tr style="border-bottom:1px solid rgba(138,145,153,0.15);">'
          + '<td class="p-2">' + t.seq + '</td>'
          + '<td class="p-2">' + t.date + '</td>'
          + '<td class="p-2">' + sideZh + '</td>'
          + '<td class="p-2">' + (t.symbol || '') + '</td>'
          + '<td class="p-2 text-right">' + (t.price != null ? Number(t.price).toFixed(4) : '—') + '</td>'
          + '<td class="p-2 text-right">' + (t.qty != null ? Number(t.qty).toFixed(4) : '—') + '</td>'
          + '<td class="p-2 text-right hidden sm:table-cell">' + (t.commission != null ? Number(t.commission).toFixed(4) : '—') + '</td>'
          + '<td class="p-2 text-right hidden sm:table-cell">' + (t.slippage != null ? Number(t.slippage).toFixed(4) : '—') + '</td>'
          + '<td class="p-2 text-right">' + pnl + '</td></tr>';
      }).join('');
    }
    function updateBacktestNavToolbar() {
      var v = __backtestState.navView || 'nav';
      var titleEl = document.getElementById('backtestNavChartTitle');
      if (titleEl) titleEl.textContent = v === 'return' ? '累计收益率（%）' : '净值曲线';
      document.querySelectorAll('.backtest-nav-view-btn').forEach(function (b) {
        var on = b.getAttribute('data-bt-view') === v;
        b.style.background = on ? 'var(--deep-purple)' : '#fff';
        b.style.color = on ? '#fff' : 'var(--deep-purple)';
      });
      var showScale = v === 'nav';
      var sep = document.getElementById('backtestNavScaleSep');
      var wrap = document.getElementById('backtestNavScaleWrap');
      if (sep) sep.classList.toggle('hidden', !showScale);
      if (wrap) wrap.classList.toggle('hidden', !showScale);
      var note = document.getElementById('backtestBenchmarkProxyNote');
      var sum = __backtestState.lastSummary;
      if (note) {
        var bm = sum && sum.benchmark;
        if (v === 'return' && bm && bm.available_from) {
          note.textContent = '收益率基准：' + backtestBenchmarkLabel(sum) + '；可回溯至 ' + bm.available_from + '（以 IAU 可用日为起点）。';
          note.classList.remove('hidden');
        } else if (v === 'return' && bm && bm.proxy_days > 0) {
          note.textContent = bm.proxy_days + ' 个交易日早于 QQQ 上市（' + (bm.qqq_ipo_date || '1999-03-10') + '），用 ' + (bm.proxy_before || '^IXIC') + ' 按比例缩放拟合';
          note.classList.remove('hidden');
        } else {
          note.textContent = '';
          note.classList.add('hidden');
        }
      }
    }
    function buildBacktestCharts(navRowsFull, summary) {
      if (typeof Chart === 'undefined') return;
      if (summary) __backtestState.lastSummary = summary;
      updateBacktestNavToolbar();
      var rangeKey = __backtestState.navRange || 'all';
      var navRows = filterBacktestNavByRange(navRowsFull, rangeKey);
      var labels = navRows.map(function (r) { return r.date; });
      var dds = navRows.map(function (r) {
        return r.drawdown_pct != null ? -Math.abs(r.drawdown_pct) : 0;
      });
      var maxPts = 2000;
      var dsDd = downsampleBacktestSeries(labels, dds, maxPts);
      var ctx = document.getElementById('chartBacktestNav');
      var ph = document.getElementById('chartBacktestNavPlaceholder');
      if (chartBacktestNav) chartBacktestNav.destroy();
      if (!ctx) return;

      var view = __backtestState.navView || 'nav';
      if (view === 'return') {
        var row0 = navRows[0] || {};
        if (!('port_ret_pct' in row0)) {
          if (ph) {
            ph.style.display = 'flex';
            ph.textContent = '暂无收益率序列：请运行 python3 scripts/import_backtest.py --enrich-benchmark 并提交 data/backtest/*.json';
          }
          chartBacktestNav = new Chart(ctx, { type: 'line', data: { labels: [], datasets: [] }, options: { responsive: true, maintainAspectRatio: false } });
        } else {
        if (ph) ph.style.display = 'none';
        var portArr = navRows.map(function (r) { return r.port_ret_pct; });
        var bhArr = navRows.map(function (r) { return r.benchmark_bh_pct != null ? r.benchmark_bh_pct : r.qqq_bh_pct; });
        var dcaArr = navRows.map(function (r) { return r.benchmark_dca_pct != null ? r.benchmark_dca_pct : r.qqq_dca_pct; });
        var mds = downsampleBacktestMulti(labels, [portArr, bhArr, dcaArr], maxPts);
        chartBacktestNav = new Chart(ctx, {
          type: 'line',
          data: {
            labels: mds.labels,
            datasets: [
              { label: '组合 (回测)', data: mds.series[0], borderColor: '#4A3D7C', backgroundColor: 'rgba(74,61,124,0.06)', fill: true, tension: 0.3, borderWidth: 2, pointRadius: 0 },
              { label: backtestBenchmarkLabel(summary) + ' 买入持有', data: mds.series[1], borderColor: '#8A9199', backgroundColor: 'rgba(138,145,153,0.04)', fill: true, tension: 0.3, borderWidth: 1.5, pointRadius: 0 },
              { label: backtestBenchmarkLabel(summary) + ' 月定投', data: mds.series[2], borderColor: '#BFA960', backgroundColor: 'rgba(191,169,96,0.04)', fill: false, tension: 0.3, borderWidth: 1.5, borderDash: [6, 3], pointRadius: 0 }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { intersect: false, mode: 'index' },
            plugins: {
              legend: { position: 'top', labels: { color: '#2d2a3e', usePointStyle: true } },
              tooltip: {
                mode: 'index',
                intersect: false,
                filter: function (item) { return item.raw != null && !isNaN(item.raw); },
                callbacks: {
                  label: function (c) {
                    var y = c.parsed.y;
                    return c.dataset.label + ': ' + (y != null ? Number(y).toFixed(2) : '—') + '%';
                  }
                }
              }
            },
            scales: {
              x: { grid: { display: false }, ticks: { color: '#8A9199', maxTicksLimit: 10 } },
              y: {
                grid: { color: 'rgba(138,145,153,0.15)' },
                ticks: { color: '#8A9199' },
                beginAtZero: false
              }
            }
          }
        });
        }
      } else {
        if (ph) ph.style.display = 'none';
        var navs = navRows.map(function (r) { return r.nav; });
        var dsNav = downsampleBacktestSeries(labels, navs, maxPts);
        var scale = __backtestState.navScale || 'linear';
        var navData = dsNav.data;
        if (scale === 'log') {
          navData = dsNav.data.map(function (v) { return v > 0 ? v : null; });
        }
        var yType = scale === 'log' ? 'logarithmic' : 'linear';
        chartBacktestNav = new Chart(ctx, {
          type: 'line',
          data: {
            labels: dsNav.labels,
            datasets: [{
              label: '净值',
              data: navData,
              borderColor: '#4A3D7C',
              backgroundColor: 'rgba(74,61,124,0.08)',
              fill: true,
              tension: 0.1,
              pointRadius: 0,
              spanGaps: scale === 'log'
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { intersect: false, mode: 'index' },
            plugins: { legend: { display: false } },
            scales: {
              x: { grid: { display: false }, ticks: { color: '#8A9199', maxTicksLimit: 10 } },
              y: {
                type: yType,
                grid: { color: 'rgba(138,145,153,0.15)' },
                ticks: { color: '#8A9199' },
                beginAtZero: scale !== 'log'
              }
            }
          }
        });
      }
      var ctx2 = document.getElementById('chartBacktestDrawdown');
      if (chartBacktestDrawdown) chartBacktestDrawdown.destroy();
      if (!ctx2) return;
      chartBacktestDrawdown = new Chart(ctx2, {
        type: 'line',
        data: {
          labels: dsDd.labels,
          datasets: [{
            label: 'Drawdown %',
            data: dsDd.data,
            borderColor: '#D64545',
            backgroundColor: 'rgba(214,69,69,0.12)',
            fill: true,
            tension: 0.2,
            borderWidth: 1.5,
            pointRadius: 0
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { intersect: false, mode: 'index' },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: function (c) {
                  var y = c.parsed.y;
                  return '回撤 ' + (y != null ? (-y).toFixed(2) : '') + '%';
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { color: '#8A9199', maxTicksLimit: 8 } },
            y: { grid: { color: 'rgba(214,69,69,0.1)' }, ticks: { color: '#8A9199' }, max: 0 }
          }
        }
      });
    }
    function downloadBacktestCsv() {
      var trades = __backtestState.lastTrades;
      if (!trades || !trades.length) return;
      function esc(v) {
        if (v == null) return '';
        var s = String(v);
        if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
        return s;
      }
      var headers = ['seq', 'date', 'side', 'symbol', 'price', 'qty', 'commission', 'slippage', 'pnl'];
      var lines = [headers.join(',')];
      trades.forEach(function (t) {
        lines.push([t.seq, t.date, t.side, t.symbol, t.price, t.qty, t.commission, t.slippage, t.pnl].map(esc).join(','));
      });
      var blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'backtest-' + __backtestState.period + '-trades.csv';
      a.click();
      URL.revokeObjectURL(a.href);
    }

    // ========== 智能粘贴解析 ==========
    let _parsedSmartTrades = [], _parsedTradeText = '';
    function parseTradeLine(line) {
      const m = line.match(/(\d{4}[-/]\d{1,2}[-/]\d{1,2})\s+(买入|卖出|Buy|Sell|[A-Z][A-Z.0-9-]*)\s+(买入|卖出|Buy|Sell|[A-Z][A-Z.0-9-]*)\s+\$?(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)(?![.\d])/i);
      if (!m || /分红|合股拆股/.test(line)) return null;
      const isAction = value => /^(买入|卖出|Buy|Sell)$/i.test(value);
      const [direction, ticker] = isAction(m[2]) ? [m[2],m[3]] : [m[3],m[2]];
      if (!isAction(direction) || isAction(ticker)) return null;
      const date = m[1].split(/[-/]/).map(n => n.padStart(2,'0')).join('-');
      const symbol = ticker.toUpperCase().replace(/^BRK-?B$/, 'BRK.B');
      const action = /卖出|sell/i.test(direction) ? '卖出' : '买入';
      const reason = Object.keys(ledgerReasons).find(k => line.includes(k) || line.includes(ledgerReasons[k]));
      const type = line.match(/再平衡|定投|投弹|投机|现金管理/)?.[0] ||
        (reason ? (reason === 'cash_fill' ? '定投' : '再平衡') : symbol === 'BOXX' ? '现金管理' : '定投');
      const fee = line.match(/(?:佣金|手续费|commission)[:：=\s]*\$?(\d+(?:\.\d+)?)(?![.\d])/i);
      if (!fee && /佣金|手续费|commission/i.test(line)) return null;
      const batch = line.match(/(?:批次|batch_id)[:：=\s]*([\w.:-]+)/i)?.[1];
      const month = line.match(/(?:信号月|signal_month)[:：=\s]*(\d{4}-\d{2})/i)?.[1];
      if ((!batch && /批次|batch_id/i.test(line)) || (!month && /信号月|signal_month/i.test(line))) return null;
      return {date,symbol,action,type,price:Number(m[4]),shares:Number(m[5]),commission:Number(fee?.[1] || 0),
        batch_id:batch, signal_month:month, rebalance_reason:reason, strategy:reason || batch || month || type==='再平衡' ? 'gmas' : undefined};
    }
    function parseSmartPaste() {
      _parsedTradeText = document.getElementById('smartPasteText').value;
      const lines = _parsedTradeText.split('\n').map(line=>line.trim()).filter(Boolean);
      const rows = lines.map(parseTradeLine);
      const result = document.getElementById('smartPasteResult');
      const button = document.getElementById('btnSubmitSmartPaste');
      _parsedSmartTrades = [];
      button.classList.add('hidden');
      if (!rows.length || rows.includes(null)) {
        result.textContent = '请检查每行交易格式（日期、方向、标的、价格、股数），未提交。';
        return;
      }
      _parsedSmartTrades = rows;
      result.innerHTML = rows.map(t => '<div class="text-xs mb-2">' +
        gmText([t.date,t.action,t.symbol,'$'+t.price,_m(t.shares)+'股','佣金 '+_usd(t.commission),_m(t.batch_id || ''),t.signal_month,ledgerReasons[t.rebalance_reason]].join(' ')) +
        ' ' + _typeTag(t.type) + '</div>').join('');
      button.classList.remove('hidden');
    }
    async function submitSmartPaste() {
      if (!_parsedSmartTrades.length) return;
      if (document.getElementById('smartPasteText').value !== _parsedTradeText) {
        parseSmartPaste();
        return;
      }
      const button = document.getElementById('btnSubmitSmartPaste');
      if (button.disabled) return;
      button.disabled = true;
      const result = await apiPost('/api/trades', {rows:_parsedSmartTrades});
      button.disabled = false;
      if (!result.ok) {
        alert(result.data?.error || '未确认保存，请先核对交易明细。');
        return;
      }
      _parsedSmartTrades = [];
      window.__closeModal('modalSmartPaste');
      var ta = document.getElementById('smartPasteText'); if (ta) ta.value = '';
      var re = document.getElementById('smartPasteResult'); if (re) re.innerHTML = '';
      var sb = document.getElementById('btnSubmitSmartPaste'); if (sb) sb.classList.add('hidden');
      await refreshLedgerViews();
    }

    // ========== 事件绑定（DOMContentLoaded 后绑定，委托到 document 捕获阶段）==========
    function bindEvents() {
      // Scrolling a long form must not step the focused price, quantity or cash.
      document.addEventListener('wheel', function(e) {
        if (e.target === document.activeElement && e.target.matches?.('input[type="number"]')) {
          e.target.blur();
        }
      }, {capture:true, passive:true});
      var root = document.documentElement || document.body;
      if (!root) {
        debugLog('documentElement 不可用，50ms 后重试', true);
        setTimeout(bindEvents, 50);
        return;
      }
      document.addEventListener('click', function (e) {
        try {
          var tdToggle = e.target.closest && e.target.closest('#toundanEstimateToggle');
          if (tdToggle) {
            e.preventDefault(); e.stopPropagation();
            var tdList = document.getElementById('toundanList');
            var tdChev = document.getElementById('toundanEstimateChevron');
            if (tdList) {
              var open = tdList.style.display === 'none';
              tdList.style.display = open ? '' : 'none';
              if (tdChev) tdChev.style.transform = open ? 'rotate(90deg)' : '';
            }
            return;
          }
          if (e.target.id === 'btnParseSmartPaste') { e.preventDefault(); e.stopPropagation(); parseSmartPaste(); return; }
          var reviewMain = e.target.closest && e.target.closest('.review-main-tab[data-review-main]');
          if (reviewMain) {
            e.preventDefault(); e.stopPropagation();
            window.__reviewSubTab(reviewMain.getAttribute('data-review-main'), false);
            return;
          }
          var rpBtn = e.target.closest && e.target.closest('.review-period-btn[data-rp]');
          if (rpBtn) {
            e.preventDefault(); e.stopPropagation();
            var rp = rpBtn.dataset.rp;
            document.querySelectorAll('.review-period-btn').forEach(function(b) {
              if (b.dataset.rp === rp) {
                b.style.background = 'var(--deep-purple)'; b.style.color = '#fff';
                b.classList.add('review-period-active');
              } else {
                b.style.background = '#fff'; b.style.color = 'var(--deep-purple)';
                b.classList.remove('review-period-active');
              }
            });
            loadStrategyReview(rp);
            return;
          }
          var btp = e.target.closest && e.target.closest('.backtest-period-btn[data-bt-period]');
          if (btp) {
            e.preventDefault(); e.stopPropagation();
            __backtestState.period = btp.getAttribute('data-bt-period');
            __backtestState.navRange = 'all';
            __backtestState.navScale = 'linear';
            document.querySelectorAll('.backtest-period-btn').forEach(function(b) {
              var on = b.getAttribute('data-bt-period') === __backtestState.period;
              b.style.background = on ? 'var(--deep-purple)' : '#fff';
              b.style.color = on ? '#fff' : 'var(--deep-purple)';
            });
            document.querySelectorAll('.backtest-nav-range-btn').forEach(function(b) {
              var on = b.getAttribute('data-bt-range') === 'all';
              b.style.background = on ? 'var(--deep-purple)' : '#fff';
              b.style.color = on ? '#fff' : 'var(--deep-purple)';
            });
            document.querySelectorAll('.backtest-nav-scale-btn').forEach(function(b) {
              var on = b.getAttribute('data-bt-scale') === 'linear';
              b.style.background = on ? 'var(--deep-purple)' : '#fff';
              b.style.color = on ? '#fff' : 'var(--deep-purple)';
            });
            if (window.__renderBacktestPanel) window.__renderBacktestPanel();
            return;
          }
          var btr = e.target.closest && e.target.closest('.backtest-nav-range-btn[data-bt-range]');
          if (btr) {
            e.preventDefault(); e.stopPropagation();
            __backtestState.navRange = btr.getAttribute('data-bt-range');
            document.querySelectorAll('.backtest-nav-range-btn').forEach(function(b) {
              var on = b.getAttribute('data-bt-range') === __backtestState.navRange;
              b.style.background = on ? 'var(--deep-purple)' : '#fff';
              b.style.color = on ? '#fff' : 'var(--deep-purple)';
            });
            var bundle = __backtestState.cache[__backtestState.period];
            if (bundle && bundle.nav) buildBacktestCharts(bundle.nav, bundle.summary);
            return;
          }
          var btv = e.target.closest && e.target.closest('.backtest-nav-view-btn[data-bt-view]');
          if (btv) {
            e.preventDefault(); e.stopPropagation();
            __backtestState.navView = btv.getAttribute('data-bt-view') || 'nav';
            if (__backtestState.navView === 'return') __backtestState.navScale = 'linear';
            document.querySelectorAll('.backtest-nav-scale-btn').forEach(function(b) {
              var on = b.getAttribute('data-bt-scale') === __backtestState.navScale;
              b.style.background = on ? 'var(--deep-purple)' : '#fff';
              b.style.color = on ? '#fff' : 'var(--deep-purple)';
            });
            var bundleV = __backtestState.cache[__backtestState.period];
            if (bundleV && bundleV.nav) buildBacktestCharts(bundleV.nav, bundleV.summary);
            return;
          }
          var bts = e.target.closest && e.target.closest('.backtest-nav-scale-btn[data-bt-scale]');
          if (bts) {
            e.preventDefault(); e.stopPropagation();
            if ((__backtestState.navView || 'nav') === 'return') return;
            __backtestState.navScale = bts.getAttribute('data-bt-scale');
            document.querySelectorAll('.backtest-nav-scale-btn').forEach(function(b) {
              var on = b.getAttribute('data-bt-scale') === __backtestState.navScale;
              b.style.background = on ? 'var(--deep-purple)' : '#fff';
              b.style.color = on ? '#fff' : 'var(--deep-purple)';
            });
            var bundle2 = __backtestState.cache[__backtestState.period];
            if (bundle2 && bundle2.nav) buildBacktestCharts(bundle2.nav, bundle2.summary);
            return;
          }
          if (e.target.id === 'btnBacktestCsv') {
            e.preventDefault(); e.stopPropagation();
            downloadBacktestCsv();
            return;
          }
          if (e.target.id === 'backtestTradesPrev') {
            e.preventDefault(); e.stopPropagation();
            if (__backtestState.page > 1) { __backtestState.page--; renderBacktestTradesPage(); }
            return;
          }
          if (e.target.id === 'backtestTradesNext') {
            e.preventDefault(); e.stopPropagation();
            var tr = __backtestState.lastTrades || [];
            if (__backtestState.page * __backtestState.pageSize < tr.length) {
              __backtestState.page++;
              renderBacktestTradesPage();
            }
            return;
          }
          if (e.target.id === 'btnSubmitSmartPaste') { e.preventDefault(); e.stopPropagation(); submitSmartPaste(); return; }
          if (e.target.id === 'btnSaveGhPat') {
            e.preventDefault(); e.stopPropagation();
            var _inp = document.getElementById('inputGhPat');
            var _pat = (_inp && _inp.value.trim()) || '';
            var _errEl = document.getElementById('ghPatError');
            if (!_pat) {
              if (_errEl) { _errEl.textContent = '请先粘贴 Token。'; _errEl.classList.remove('hidden'); }
              return;
            }
            localStorage.setItem('__ghPatTianfu', _pat);
            if (window.__closeModal) window.__closeModal('modalGhPat');
            if (window.__doTriggerWorkflow) window.__doTriggerWorkflow(_pat);
            return;
          }
          if (e.target.id === 'chkShowPat') {
            var _patInp = document.getElementById('inputGhPat');
            if (_patInp) _patInp.type = e.target.checked ? 'text' : 'password';
            return;
          }
          var sumPBtn = e.target.closest && e.target.closest('.sum-period-btn[data-period]');
          if (sumPBtn) {
            e.preventDefault(); e.stopPropagation();
            var sp = sumPBtn.dataset.period;
            document.querySelectorAll('.sum-period-btn').forEach(function(b) {
              if (b.dataset.period === sp) { b.style.background = 'var(--deep-purple)'; b.style.color = '#fff'; }
              else { b.style.background = '#fff'; b.style.color = 'var(--deep-purple)'; }
            });
            loadTradeSummary(sp);
            return;
          }
          var cmpBtn = e.target.closest && e.target.closest('.chart-cmp-btn[data-mode]');
          if (cmpBtn) {
            e.preventDefault(); e.stopPropagation();
            chartCompareMode = cmpBtn.dataset.mode;
            heatmapCompareMode = 'selected';
            document.querySelectorAll('.chart-cmp-btn').forEach(function(b) {
              if (b.dataset.mode === chartCompareMode) { b.style.background = 'var(--deep-purple)'; b.style.color = '#fff'; }
              else { b.style.background = '#fff'; b.style.color = 'var(--deep-purple)'; }
            });
            document.querySelectorAll('.heat-cmp-btn').forEach(function(b) {
              b.style.background = '#fff'; b.style.color = 'var(--deep-purple)';
            });
            buildReturnsChart(currentPeriod);
            updateReturnsCards(returnsOverview && returnsOverview.cards);
            if (window.__monthlyReturnsData) renderMonthlyHeatmap(window.__monthlyReturnsData);
            var riskKey = periodToRiskKey(currentPeriod);
            updateRiskMetrics(returnsOverview && returnsOverview.risk_metrics ? returnsOverview.risk_metrics[riskKey] : null, returnsOverview && returnsOverview.risk_free_rate_pct);
            updateMwrrCompare(returnsOverview && returnsOverview.cards, riskKey);
            return;
          }
          var heatBtn = e.target.closest && e.target.closest('.heat-cmp-btn[data-mode]');
          if (heatBtn) {
            e.preventDefault(); e.stopPropagation();
            heatmapCompareMode = heatmapCompareMode === 'all' ? 'selected' : heatBtn.dataset.mode;
            document.querySelectorAll('.heat-cmp-btn').forEach(function(b) {
              if (b.dataset.mode === heatmapCompareMode) { b.style.background = 'var(--deep-purple)'; b.style.color = '#fff'; }
              else { b.style.background = '#fff'; b.style.color = 'var(--deep-purple)'; }
            });
            if (window.__monthlyReturnsData) renderMonthlyHeatmap(window.__monthlyReturnsData);
            return;
          }
          var card = e.target.closest && e.target.closest('.returns-card[data-period]');
          if (card) { e.preventDefault(); e.stopPropagation(); setPeriod(card.dataset.period); return; }
          var periodBtn = e.target.closest && e.target.closest('.period-btn[data-period]');
          if (periodBtn) { e.preventDefault(); e.stopPropagation(); setPeriod(periodBtn.dataset.period); return; }
          var toggleBtn = e.target.closest && e.target.closest('.btn-toggle-sensitive');
          if (toggleBtn) { e.preventDefault(); e.stopPropagation(); toggleSensitive(); return; }
          var historyTab = e.target.closest && e.target.closest('.history-tab[data-tab]');
          if (historyTab) { e.preventDefault(); e.stopPropagation(); showHistoryTab(historyTab.dataset.tab); return; }
          var typeFilterBtn = e.target.closest && e.target.closest('.trade-type-filter-btn[data-type]');
          if (typeFilterBtn) {
            e.preventDefault(); e.stopPropagation();
            if (typeFilterBtn.dataset.type === '__all__') {
              var allActive = typeFilterBtn.getAttribute('aria-pressed') === 'true';
              document.querySelectorAll('.trade-type-filter-btn[data-type]:not([data-type="__all__"])').forEach(function (b) {
                _setTradeTypeFilterBtnStyle(b, !allActive);
              });
              _setTradeTypeFilterBtnStyle(typeFilterBtn, !allActive);
            } else {
              var active = typeFilterBtn.getAttribute('aria-pressed') === 'true';
              _setTradeTypeFilterBtnStyle(typeFilterBtn, !active);
              syncTradeTypeAllBtn();
            }
            renderTradesTable();
            return;
          }
          if (e.target.id === 'btnAddFund') {
            e.preventDefault(); e.stopPropagation();
            fundEditIndex = null;
            var tit = document.getElementById('modalFundTitle'); if (tit) tit.textContent = '批量添加入出金';
            var form = document.getElementById('formFund'); if (form) form.reset();
            openModal('modalFund'); return;
          }
          if (e.target.id === 'cancelFund') { e.preventDefault(); e.stopPropagation(); closeModal('modalFund'); return; }
          if (e.target.closest?.('#btnAddTrade')) {
            e.preventDefault(); e.stopPropagation();
            tradeEditIndex = null;
            var tit = document.getElementById('modalTradeTitle'); if (tit) tit.textContent = '添加交易';
            var form = document.getElementById('formTrade'); if (form) form.reset();
            openModal('modalTrade'); return;
          }
          var btnSyncCorp = e.target.closest && e.target.closest('#btnSyncCorpActions');
          if (btnSyncCorp) {
            e.preventDefault(); e.stopPropagation();
            if (window.__isCloudMode) return;
            (async function() {
              var btn = document.getElementById('btnSyncCorpActions');
              var originalHTML = btn ? btn.innerHTML : '';
              if (btn) {
                btn.disabled = true;
                btn.innerHTML = '<i class="fas fa-rotate fa-spin mr-1"></i>同步中...';
              }
              try {
                var result = await apiPost('/api/corp-actions/sync', {});
                var toast = document.getElementById('toastCorpSync');
                if (result.ok && result.data) {
                  var n = (result.data.inserted && result.data.inserted.length) || 0;
                  if (toast) {
                    toast.textContent = '同步完成：新增 ' + n + ' 条记录（分红/合股拆股）。';
                    toast.classList.remove('hidden');
                    setTimeout(function() { if (toast) toast.classList.add('hidden'); }, 6000);
                  }
                  await refreshLedgerViews();
                } else {
                  alert('同步失败，请检查后端是否运行');
                }
              } catch (err1) {
                alert('同步失败');
              }
              if (btn) {
                btn.disabled = false;
                btn.innerHTML = originalHTML;
              }
            })();
            return;
          }
          if (e.target.id === 'cancelTrade') { e.preventDefault(); e.stopPropagation(); closeModal('modalTrade'); return; }
          var btnFundEdit = e.target.closest && e.target.closest('.btn-fund-edit');
          if (btnFundEdit) {
            e.preventDefault(); e.stopPropagation();
            debugLog('点击：编辑出入金');
            var idx = parseInt(btnFundEdit.getAttribute('data-index'), 10);
            if (isNaN(idx) || idx < 0 || idx >= fundRecords.length) { debugLog('编辑出入金：索引无效 idx=' + idx, true); return; }
            var r = fundRecords[idx];
            var form = document.getElementById('formFund');
            if (form) {
              var dateEl = form.elements && form.elements['date'];
              var amountEl = form.elements && form.elements['amount'];
              var noteEl = form.elements && form.elements['note'];
              if (dateEl) dateEl.value = r.date || '';
              if (amountEl) amountEl.value = r.amount != null ? r.amount : '';
              if (noteEl) noteEl.value = r.note || '';
            }
            fundEditIndex = idx;
            var tit = document.getElementById('modalFundTitle'); if (tit) tit.textContent = '编辑出入金';
            openModal('modalFund'); return;
          }
          var btnFundDelete = e.target.closest && e.target.closest('.btn-fund-delete');
          if (btnFundDelete) {
            e.preventDefault(); e.stopPropagation();
            debugLog('点击：删除出入金');
            var idx = parseInt(btnFundDelete.getAttribute('data-index'), 10);
            if (isNaN(idx) || idx < 0 || idx >= fundRecords.length) { debugLog('删除出入金：索引无效', true); return; }
            if (!confirm('确定删除这条出入金记录？')) return;
            apiPost('/api/fund-records/delete', { index: idx }).then(function(result) {
              if (result.ok) { debugLog('删除出入金成功'); refreshLedgerViews(); }
              else { debugLog('删除出入金失败 status=' + result.status, true); alert(result.status === 404 ? '删除失败（索引无效或请刷新后重试）' : '删除失败'); }
            }).catch(function(err) { debugLog('删除出入金异常: ' + (err && err.message), true); alert('删除失败'); });
            return;
          }
          var btnTradeEdit = e.target.closest && e.target.closest('.btn-trade-edit');
          if (btnTradeEdit) {
            e.preventDefault(); e.stopPropagation();
            debugLog('点击：编辑交易');
            var idx = parseInt(btnTradeEdit.getAttribute('data-index'), 10);
            if (isNaN(idx) || idx < 0 || idx >= trades.length) { debugLog('编辑交易：索引无效', true); return; }
            var r = trades[idx];
            var form = document.getElementById('formTrade');
            if (form) {
              var dateEl = form.elements && form.elements['date'];
              if (dateEl) dateEl.value = r.date || '';
              form.symbol.value = r.symbol || '';
              var actionEl = form.elements && form.elements['tradeAction'];
              if (actionEl) actionEl.value = r.action || '买入';
              form.price.value = r.price != null ? r.price : '';
              form.shares.value = r.shares != null ? r.shares : '';
              form.commission.value = r.commission != null ? r.commission : 0;
              form.type.value = r.type || '定投';
              for (const key of ['batch_id','signal_month','rebalance_reason']) form.elements[key].value = r[key] || '';
            }
            tradeEditIndex = idx;
            var tit = document.getElementById('modalTradeTitle'); if (tit) tit.textContent = '编辑交易';
            openModal('modalTrade'); return;
          }
          var btnCopyOrder = e.target.closest && e.target.closest('.btn-copy-order');
          if (btnCopyOrder) {
            e.preventDefault(); e.stopPropagation();
            var orderText = btnCopyOrder.getAttribute('data-order');
            if (orderText && navigator.clipboard) {
              navigator.clipboard.writeText(orderText).then(function() {
                var orig = btnCopyOrder.innerHTML;
                btnCopyOrder.innerHTML = '<i class="fas fa-check mr-1"></i>已复制';
                btnCopyOrder.style.color = '#0d9488';
                btnCopyOrder.style.borderColor = '#0d9488';
                setTimeout(function() { btnCopyOrder.innerHTML = orig; btnCopyOrder.style.color = ''; btnCopyOrder.style.borderColor = ''; }, 1500);
              });
            }
            return;
          }
          var btnTradeDelete = e.target.closest && e.target.closest('.btn-trade-delete');
          if (btnTradeDelete) {
            e.preventDefault(); e.stopPropagation();
            debugLog('点击：删除交易');
            var idx = parseInt(btnTradeDelete.getAttribute('data-index'), 10);
            if (isNaN(idx) || idx < 0 || idx >= trades.length) { debugLog('删除交易：索引无效', true); return; }
            if (!confirm('确定删除这条交易记录？')) return;
            apiPost('/api/trades/delete', { index: idx }).then(function(result) {
              if (result.ok) { debugLog('删除交易成功'); refreshLedgerViews(); }
              else { debugLog('删除交易失败 status=' + result.status, true); alert(result.status === 404 ? '删除失败（索引无效或请刷新后重试）' : '删除失败'); }
            }).catch(function(err) { debugLog('删除交易异常: ' + (err && err.message), true); alert('删除失败'); });
            return;
          }
          if (e.target.id === 'modalFund') { e.preventDefault(); closeModal('modalFund'); return; }
          if (e.target.id === 'modalTrade') { e.preventDefault(); closeModal('modalTrade'); return; }
        } catch (err) {}
      }, true);

      document.addEventListener('change', function (e) {
        try {
          if (e.target && e.target.id === 'tradeFilterSymbol') {
            renderTradesTable();
          }
        } catch (err) {}
      }, true);

      document.addEventListener('submit', async function (e) {
        if (e.target.id === 'formFund') {
          e.preventDefault();
          try {
            var form = e.target;
            var fd = new FormData(form);
            var body = { date: fd.get('date'), amount: Number(fd.get('amount')), note: fd.get('note') || '' };
            var result = fundEditIndex !== null
              ? await apiPost('/api/fund-records/update', Object.assign({ index: fundEditIndex }, body))
              : await apiPost('/api/fund-records', body);
            if (result.ok) {
              closeModal('modalFund');
              form.reset();
              fundEditIndex = null;
              var tit = document.getElementById('modalFundTitle'); if (tit) tit.textContent = '批量添加入出金';
              await refreshLedgerViews();
            } else { alert(result.data?.error || '提交失败，请检查后端是否运行'); }
          } catch (err) { debugLog('formFund: ' + (err && err.message), true); alert('提交失败'); }
          return;
        }
        if (e.target.id === 'formTrade') {
          e.preventDefault();
          try {
            var form = e.target;
            var fd = new FormData(form);
            var sym = fd.get('symbol').trim().toUpperCase();
            var tradeType = fd.get('type') || '定投';
            if ((tradeType === '分红' || tradeType === '合股拆股') && tradeEditIndex === null) {
              alert('分红与合股拆股只能由「同步分红/拆股」自动生成；要对账请编辑已有的记录。');
              return;
            }
            var body = { date: fd.get('date'), symbol: sym, action: fd.get('tradeAction') || '买入', price: Number(fd.get('price')), shares: Number(fd.get('shares')), commission: Number(fd.get('commission')) || 0, type: tradeType };
            for (const key of ['batch_id','signal_month','rebalance_reason']) body[key] = fd.get(key).trim();
            if (body.batch_id || body.signal_month || body.rebalance_reason || tradeType === '再平衡') body.strategy = 'gmas';
            var result = tradeEditIndex !== null
              ? await apiPost('/api/trades/update', Object.assign({ index: tradeEditIndex }, body))
              : await apiPost('/api/trades', body);
            if (result.ok) {
              closeModal('modalTrade');
              form.reset();
              tradeEditIndex = null;
              var tit = document.getElementById('modalTradeTitle'); if (tit) tit.textContent = '添加交易';
              await refreshLedgerViews();
            } else { alert(result.data?.error || '提交失败，请检查后端是否运行'); }
          } catch (err) { debugLog('formTrade: ' + (err && err.message), true); alert('提交失败'); }
        }
      }, true);
    }

    async function checkBackendVersion() {
      if (window.__isCloudMode) return;
      var banner = document.getElementById('bannerRestartBackend');
      if (!banner) return;
      var data = await apiGet('/api/version');
      if (!data || !data.edit_delete) {
        banner.classList.remove('hidden');
        banner.classList.add('block');
      } else {
        banner.classList.add('hidden');
        banner.classList.remove('block');
      }
    }
    async function doInit() {
      window.__navClick = showSection;
      window.__setPeriod = setPeriod;
      window.__toggleSensitive = toggleSensitive;
      window.__refreshAllViews = refreshAllViews;
      window.__historyTab = showHistoryTab;
      window.__openModal = openModal;
      window.__closeModal = closeModal;
      if (window.__acceptanceReadOnly) {
        document.querySelectorAll('#btnAddFund,#btnAddTrade,#btnSmartPaste,#btnSyncCorpActions,#section-history th:last-child.cloud-hide-col').forEach(el=>{
          el.style.display='none';
          el.disabled=true;
        });
      }
      if (window.__isCloudMode) {
        window.__sensitiveHidden = true;
        document.querySelectorAll('.btn-toggle-sensitive').forEach(function(b) { b.style.display = 'none'; });
        ['btnAddFund','btnAddTrade','btnSmartPaste','btnSyncCorpActions'].forEach(function(id) {
          var el = document.getElementById(id); if (el) el.style.display = 'none';
        });
        document.querySelectorAll('.cloud-hide-col').forEach(function(el) { el.style.display = 'none'; });
        var fundTabBtn = document.querySelector('.history-tab[data-tab="fund"]');
        if (fundTabBtn) fundTabBtn.style.display = 'none';
        var route = window.__parseHash ? window.__parseHash(window.location.hash) : null;
        if (!route || route.section === 'history') {
          var histTab = (route && route.sub === 'fund') ? 'trades' : ((route && route.sub) || 'trades');
          showHistoryTab(histTab, true);
        }
        var bannerEl = document.getElementById('bannerRestartBackend');
        if (bannerEl) bannerEl.style.display = 'none';
      }
      initTradeTypeFilters();
      if (window.__applyRoute) window.__applyRoute();
      if (window.__isCloudMode) await ensureCloudVersion();
      else await ensureLocalVersion();
      updateGlobalStatusBar({});
      checkBackendVersion();
    }

    bindEvents();
    doInit();

    // ========== URL 参数自动录入交易 ==========
    (async function autoTradeFromURL() {
      if (window.__isCloudMode || window.__acceptanceReadOnly) return;
      var params = new URLSearchParams(window.location.search);
      var date = params.get('date'), symbol = params.get('symbol'),
          price = params.get('price'), shares = params.get('shares');
      if (!date || !symbol || !price || !shares) return;
      symbol = symbol.trim().toUpperCase();
      var action = params.get('tradeAction') || '买入';
      var commission = Number(params.get('commission')) || 0;
      var type = params.get('type') || '定投';
      if (symbol === 'BOXX' && !params.has('type')) type = '现金管理';
      var body = {
        date: date.trim(), symbol: symbol, action: action,
        price: Number(price), shares: Number(shares),
        commission: commission, type: type
      };
      history.replaceState(null, '', window.location.pathname);
      if (!window.confirm('确认录入已成交交易？' + [date, action, symbol, type, price, '×', _m(shares), '佣金', _usd(commission)].join(' '))) return;
      var result = await apiPost('/api/trades', body);
      if (result.ok) {
        showSection('history');
        showHistoryTab('trades');
        await refreshLedgerViews();
      } else {
        alert('URL 自动录入失败，请检查后端是否运行');
      }
    })();
