    function toggleSensitive() {
      if (window.__isCloudMode) return;
      window.__sensitiveHidden = !window.__sensitiveHidden;
      var label = window.__sensitiveHidden ? '显示敏感信息' : '一键隐藏';
      document.querySelectorAll('.btn-toggle-sensitive').forEach(function(b) {
        var sp = b.querySelector('span');
        if (sp) sp.textContent = label; else b.textContent = label;
        var ic = b.querySelector('i');
        if (ic) ic.className = window.__sensitiveHidden ? 'fas fa-eye' : 'fas fa-eye-slash';
      });
      refreshAllViews();
    }
    function refreshAllViews() {
      renderAllocation();
      if (_analysisOpenSymbol && _analysisRawBundle) _renderAssetAnalysisChart();
      if (_analysisTradeData) _renderAnalysisTradeTable(_analysisTradeData);
      renderFundTable();
      renderTradesTable();
      try { renderTradeCalendar(trades.filter(inLedgerEra)); }
      catch (e) { console.error('renderTradeCalendar 失败（已隔离）:', e); }
      if (returnsOverview) {
        updateReturnsCards(returnsOverview.cards || {});
        buildReturnsChart(currentPeriod);
        if (_driverData) renderStrategyDriver(_driverData);
      }
      loadTradeSummary();
      loadSignals();
      __lazyLoaded.signals = true;
      var stressBlock = document.getElementById('stressResultBlock');
      if (stressBlock && !stressBlock.classList.contains('hidden')) loadStressTest();
      var activeRevBtn = document.querySelector('.review-period-btn.review-period-active');
      loadStrategyReview(activeRevBtn ? activeRevBtn.dataset.rp : 'all');
      __lazyLoaded.review = true;
    }

    // ========== 资产盈亏归因分析（V2：周期切换 + VWAC + ▲买入 / ▼卖出 散点）==========
    var chartAssetAnalysis = null;
    var _analysisOpenSymbol = null;
    var _analysisTradeData = null;
    var _analysisRawBundle = null;
    var _analysisRange = '1y';
    var _analysisTradesCache = null;

    function _renderAnalysisQuickPills(activeSym) {
      var host = document.getElementById('analysisAssetQuickPills');
      if (!host) return;
      host.innerHTML = ['QLD', 'QQQM', 'BRK.B', 'IAU', 'BOXX'].map(function(sym) {
        var on = sym === activeSym;
        return '<button type="button" data-quick-sym="' + sym + '" class="px-2 py-0.5 rounded text-[11px] font-semibold tf-num cursor-pointer" '
          + 'style="' + (on
            ? 'background:var(--tf-brand);color:var(--tf-brand-fg);border:1px solid var(--tf-brand);'
            : 'background:var(--tf-subtle);color:var(--tf-text2);border:1px solid var(--tf-border);')
          + '">' + sym + '</button>';
      }).join('');
      host.querySelectorAll('[data-quick-sym]').forEach(function(btn) {
        btn.onclick = function() { loadAssetAnalysis(btn.dataset.quickSym, { forceOpen: true }); };
      });
    }

    function _renderAnalysisTradeTable(rows) {
      var tableEl = document.getElementById('analysisTradeTable');
      if (!tableEl || !rows || !rows.length) {
        if (tableEl) tableEl.innerHTML = '<p class="text-xs" style="color:var(--tf-text3);">当前周期内暂无该标的买入归因明细（分红与拆股不计入买卖散点，已计入持仓股数与 VWAC）。</p>';
        return;
      }
      var hide = window.__isCloudMode || window.__sensitiveHidden;
      var totalPnl = rows.reduce(function(s, r) { return s + (Number(r.pnl) || 0); }, 0);
      var typeColors = { '再平衡': '#0D7A5F', '定投': '#3B2E68', '月投': '#3B2E68', '投弹': '#B45309', '现金管理': '#0284C7' };
      var byType = {};
      rows.forEach(function(r) {
        var k = r.type_label || r.type || '其他';
        if (!byType[k]) byType[k] = { pnl: 0, count: 0 };
        byType[k].pnl += (Number(r.pnl) || 0);
        byType[k].count++;
      });
      var summaryHtml = '<div class="flex flex-wrap items-center gap-3 mb-2.5 text-xs tf-num">';
      Object.keys(byType).forEach(function(k) {
        var v = byType[k];
        var pc = v.pnl >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)';
        var pnlStr = hide ? '***' : (v.pnl >= 0 ? '+$' : '−$') + Math.abs(v.pnl).toFixed(2);
        summaryHtml += '<div class="flex items-center gap-1.5"><span style="width:8px;height:8px;border-radius:50%;display:inline-block;background:' + (typeColors[k] || '#64748B') + ';"></span><span style="color:var(--tf-text2);">' + gmText(k) + ' ' + v.count + '笔</span><span class="font-semibold" style="color:' + pc + ';">' + pnlStr + '</span></div>';
      });
      var tpc = totalPnl >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)';
      summaryHtml += '<div class="flex items-center gap-1.5 ml-auto"><span style="color:var(--tf-text3);">合计</span><span class="font-bold" style="color:' + tpc + ';">' + (hide ? '***' : (totalPnl >= 0 ? '+$' : '−$') + Math.abs(totalPnl).toFixed(2)) + '</span></div></div>';

      var tblHtml = summaryHtml + '<div class="overflow-x-auto rounded-lg" style="border:1px solid var(--tf-border);"><table class="w-full text-xs tf-num"><thead style="background:var(--tf-subtle);"><tr>'
        + '<th class="py-2 px-3 text-left">成交日期</th>'
        + '<th class="py-2 px-3 text-left">类别</th>'
        + '<th class="py-2 px-3 text-right">买入价</th>'
        + '<th class="py-2 px-3 text-right">现价</th>'
        + '<th class="py-2 px-3 text-right cloud-hide-col">股数</th>'
        + '<th class="py-2 px-3 text-right cloud-hide-col">盈亏</th>'
        + '<th class="py-2 px-3 text-right">收益率</th>'
        + '</tr></thead><tbody>';
      rows.slice().reverse().forEach(function(r) {
        var retNum = Number(r.return_pct || 0);
        var pnlNum = Number(r.pnl || 0);
        var pc = retNum >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)';
        var tc = typeColors[r.type_label] || '#64748B';
        tblHtml += '<tr>'
          + '<td class="py-2 px-3 whitespace-nowrap">' + gmText(r.date) + '</td>'
          + '<td class="py-2 px-3"><span class="px-1.5 py-0.5 rounded font-semibold" style="background:' + tc + '1a;color:' + tc + ';">' + gmText(r.type_label || r.type) + '</span></td>'
          + '<td class="py-2 px-3 text-right">$' + Number(r.buy_price).toFixed(2) + '</td>'
          + '<td class="py-2 px-3 text-right">$' + Number(r.current_price).toFixed(2) + '</td>'
          + '<td class="py-2 px-3 text-right cloud-hide-col">' + (hide ? '***' : gmText(r.shares)) + '</td>'
          + '<td class="py-2 px-3 text-right font-semibold cloud-hide-col" style="color:' + (pnlNum >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)') + ';">' + (hide ? '***' : (pnlNum >= 0 ? '+$' : '−$') + Math.abs(pnlNum).toFixed(2)) + '</td>'
          + '<td class="py-2 px-3 text-right font-bold" style="color:' + pc + ';">' + (retNum >= 0 ? '+' : '−') + Math.abs(retNum).toFixed(2) + '%</td>'
          + '</tr>';
      });
      tblHtml += '</tbody></table></div>';
      tableEl.innerHTML = tblHtml;
    }

    function _sliceSeriesByRange(priceSeries, costSeries, rangeKey) {
      if (!Array.isArray(priceSeries) || !priceSeries.length || rangeKey === 'all') {
        return { prices: priceSeries || [], costs: costSeries || [] };
      }
      var last = priceSeries[priceSeries.length - 1].date;
      var end = new Date(last + 'T12:00:00');
      var months = rangeKey === '3m' ? 3 : (rangeKey === '6m' ? 6 : 12);
      var cutoff = new Date(end);
      cutoff.setMonth(cutoff.getMonth() - months);
      var cutStr = cutoff.toISOString().slice(0, 10);
      var outP = [], outC = [];
      for (var i = 0; i < priceSeries.length; i++) {
        if (priceSeries[i].date >= cutStr) {
          outP.push(priceSeries[i]);
          if (Array.isArray(costSeries) && i < costSeries.length) outC.push(costSeries[i]);
        }
      }
      return outP.length ? { prices: outP, costs: outC } : { prices: priceSeries, costs: costSeries || [] };
    }

    function _renderAssetAnalysisChart() {
      var data = _analysisRawBundle;
      var symbol = _analysisOpenSymbol;
      if (!data || !symbol) return;
      var phEl = document.getElementById('chartAnalysisPlaceholder');
      var ctx = document.getElementById('chartAssetAnalysis');
      if (!ctx) return;

      var hideCost = window.__isCloudMode || window.__sensitiveHidden || !Array.isArray(data.cost_series);
      var sliced = _sliceSeriesByRange(data.price_series || [], hideCost ? [] : data.cost_series, _analysisRange);
      var labels = sliced.prices.map(function(p) { return p.date.slice(5); });
      var fullDates = sliced.prices.map(function(p) { return p.date; });
      var priceData = sliced.prices.map(function(p) { return p.close; });
      var costData = hideCost ? [] : sliced.costs.map(function(c) { return c ? c.vwac : null; });

      var buyLine = new Array(labels.length).fill(null);
      var sellLine = new Array(labels.length).fill(null);
      var buyMeta = {}, sellMeta = {};
      (data.buy_points || []).forEach(function(bp) {
        var idx = fullDates.indexOf(bp.date);
        if (idx < 0) return;
        buyLine[idx] = bp.price;
        buyMeta[idx] = { side: 'buy', date: bp.date, shares: bp.shares, label: bp.label || bp.type || '买入', type: bp.type, price: bp.price };
      });
      var normSym = symbol === 'BRK-B' ? 'BRK.B' : symbol;
      var allLedger = (_analysisTradesCache || trades || []);
      allLedger.forEach(function(t) {
        var ts = t.symbol === 'BRK-B' ? 'BRK.B' : t.symbol;
        if (ts !== normSym || t.action !== '卖出' || t.type === '合股拆股' || t.type === '分红') return;
        var d = (t.date || '').slice(0, 10);
        var idx = fullDates.indexOf(d);
        if (idx < 0 || t.price == null) return;
        sellLine[idx] = Number(t.price);
        sellMeta[idx] = { side: 'sell', date: d, shares: t.shares, label: t.type || '卖出', type: t.type, price: Number(t.price) };
      });

      if (phEl) phEl.style.display = 'none';
      if (chartAssetAnalysis) chartAssetAnalysis.destroy();

      var brandCol = _tfVar('--tf-brand', '#3B2E68');
      var goldCol = _tfVar('--tf-gold', '#C5A858');
      var posCol = _tfVar('--tf-pos', '#0D7A5F');
      var negCol = _tfVar('--tf-neg', '#C83333');
      var tickCol = _tfVar('--tf-text3', '#64748B');
      var noteEl = document.getElementById('analysisPointNote');
      if (noteEl) noteEl.textContent = '点击图上 ▲买入 / ▼卖出 标记点可查看单笔成交快照';

      chartAssetAnalysis = new Chart(ctx, {
        type: 'line',
        data: {
          labels: labels,
          datasets: [
            {
              label: symbol + ' 收盘价', data: priceData,
              borderColor: brandCol,
              backgroundColor: _isDarkTheme() ? 'rgba(148,132,242,0.12)' : 'rgba(59,46,104,0.06)',
              fill: hideCost ? false : { target: 1, above: 'rgba(13,122,95,0.12)', below: 'rgba(200,51,51,0.10)' },
              tension: 0.25, borderWidth: 2, pointRadius: 0, order: 3,
            },
            {
              label: 'VWAC 均价', hidden: hideCost, data: costData,
              borderColor: goldCol, borderDash: [6, 3],
              borderWidth: 1.6, pointRadius: 0, fill: false, order: 2, spanGaps: false,
            },
            {
              label: '买入点', data: buyLine,
              borderColor: '#FFFFFF', borderWidth: 1.2, backgroundColor: posCol,
              pointStyle: 'triangle', pointRadius: 7, pointHoverRadius: 9,
              showLine: false, order: 1, _meta: buyMeta,
            },
            {
              label: '卖出点', data: sellLine,
              borderColor: '#FFFFFF', borderWidth: 1.2, backgroundColor: negCol,
              pointStyle: 'triangle', rotation: 180, pointRadius: 7, pointHoverRadius: 9,
              showLine: false, order: 0, _meta: sellMeta,
            },
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { intersect: false, mode: 'nearest' },
          onClick: function(evt, elements) {
            if (!elements || !elements.length || !noteEl) return;
            var hit = elements.find(function(el) { return el.datasetIndex >= 2; });
            if (!hit) return;
            var ds = chartAssetAnalysis.data.datasets[hit.datasetIndex];
            var m = ds._meta && ds._meta[hit.index];
            if (!m) return;
            var sideTxt = m.side === 'sell' ? '▼ 卖出' : '▲ 买入';
            noteEl.textContent = sideTxt + ' · ' + m.date + ' · ' + symbol + ' @ $' + m.price + ' · ' + _m(m.shares + '股') + ' · ' + (m.label || '');
          },
          plugins: {
            legend: {
              position: 'top',
              labels: {
                filter: function(item) { return !hideCost || item.datasetIndex !== 1; },
                color: _tfVar('--tf-text1', '#0F172A'), usePointStyle: true, font: { size: 11 }
              }
            },
            tooltip: {
              filter: function(item) { return item.raw != null; },
              callbacks: {
                label: function(ctx) {
                  if (ctx.datasetIndex >= 2) {
                    var m = ctx.dataset._meta && ctx.dataset._meta[ctx.dataIndex];
                    if (m) return m.label + ': ' + _m(m.shares + '股') + ' @ $' + m.price + ' (' + m.date + ')';
                  }
                  return ctx.dataset.label + ': ' + (ctx.datasetIndex === 1 ? _m('$' + (ctx.parsed.y != null ? ctx.parsed.y.toFixed(2) : '--')) : '$' + (ctx.parsed.y != null ? ctx.parsed.y.toFixed(2) : '--'));
                }
              }
            }
          },
          scales: {
            x: { grid: { display: false }, ticks: { color: tickCol, maxTicksLimit: 12, font: { size: 10 } } },
            y: { grace: '8%', grid: { color: 'rgba(148,163,184,0.18)' }, ticks: { color: tickCol, font: { size: 10 }, callback: function(v) { return '$' + v; } } }
          }
        }
      });
    }

    async function loadAssetAnalysis(symbol, opts) {
      opts = opts || {};
      var panel = document.getElementById('assetAnalysisPanel');
      if (!panel) return;

      if (!opts.forceOpen && _analysisOpenSymbol === symbol && !panel.classList.contains('hidden')) {
        panel.classList.add('hidden');
        _analysisOpenSymbol = null;
        renderAllocation();
        return;
      }

      var titleEl = document.getElementById('analysisTitle');
      var phEl = document.getElementById('chartAnalysisPlaceholder');
      var metricsEl = document.getElementById('analysisMetrics');
      if (titleEl) titleEl.textContent = symbol + ' · 周期内价格曲线与买卖点归因';
      _renderAnalysisQuickPills(symbol);
      if (phEl) { phEl.style.display = 'flex'; phEl.textContent = '加载中…'; }
      if (metricsEl) metricsEl.innerHTML = '';
      panel.classList.remove('hidden');
      _analysisOpenSymbol = symbol;
      renderAllocation();
      if (!opts.noScroll) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

      var reqs = [apiGet('/api/asset-analysis/' + encodeURIComponent(symbol))];
      if (!_analysisTradesCache) reqs.push(apiGet('/api/trades'));
      var results = await Promise.all(reqs);
      var data = results[0];
      if (results.length > 1 && Array.isArray(results[1])) _analysisTradesCache = results[1];
      if (_analysisOpenSymbol !== symbol) return;
      if (!data || data.error) {
        if (phEl) phEl.textContent = data ? data.error : '请求失败';
        _analysisRawBundle = null;
        return;
      }
      _analysisRawBundle = data;
      _renderAssetAnalysisChart();

      if (metricsEl && data.metrics) {
        var m = data.metrics;
        var hideCost = window.__isCloudMode || window.__sensitiveHidden || !Array.isArray(data.cost_series);
        if (hideCost || m.avg_cost == null || m.yoc_pct == null) {
          metricsEl.innerHTML = '<div class="p-3 rounded-lg text-xs" style="background:var(--tf-subtle);border:1px solid var(--tf-border);color:var(--tf-text2);">现价 $' + m.current_price + ' · 持仓成本已隐藏</div>';
        } else {
          var yocColor = m.yoc_pct >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)';
          var ddColor = m.max_drawdown_pct < 0 ? 'var(--tf-neg)' : 'var(--tf-pos)';
          var ddPeriod = m.max_drawdown_period ? m.max_drawdown_period.start + ' ~ ' + m.max_drawdown_period.end : '--';
          var alphaHtml = '';
          if (m.strategy_alpha) {
            alphaHtml = Object.keys(m.strategy_alpha).map(function(k) {
              var v = m.strategy_alpha[k];
              return '<div class="flex justify-between text-xs"><span>' + gmText(k) + '</span><span style="color:' + (v >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)') + ';font-weight:600;">' + (v >= 0 ? '+' : '') + v + '%</span></div>';
            }).join('');
          } else {
            alphaHtml = '<div class="text-xs" style="color:var(--tf-text3);">暂无数据</div>';
          }
          metricsEl.innerHTML =
            '<div class="p-3 rounded-lg" style="background:var(--tf-subtle);border:1px solid var(--tf-border);"><div class="text-[11px] font-semibold" style="color:var(--tf-text3);">成本回报率 (Yield on Cost)</div><div class="text-lg font-bold mt-1" style="color:' + yocColor + ';">' + (m.yoc_pct >= 0 ? '+' : '') + m.yoc_pct + '%</div><div class="text-[11px] mt-1" style="color:var(--tf-text2);">均价 $'+Number(m.avg_cost).toFixed(2)+' → 现价 $'+m.current_price+'</div></div>'
            + '<div class="p-3 rounded-lg" style="background:var(--tf-subtle);border:1px solid var(--tf-border);"><div class="text-[11px] font-semibold" style="color:var(--tf-text3);">策略贡献度 (买入后30日均价)</div><div class="mt-1.5 space-y-1">' + alphaHtml + '</div></div>'
            + '<div class="p-3 rounded-lg" style="background:var(--tf-subtle);border:1px solid var(--tf-border);"><div class="text-[11px] font-semibold" style="color:var(--tf-text3);">周期内最大持仓压力</div><div class="text-lg font-bold mt-1" style="color:' + ddColor + ';">' + m.max_drawdown_pct + '%</div><div class="text-[11px] mt-1" style="color:var(--tf-text2);">' + ddPeriod + '</div></div>';
        }
      }

      _analysisTradeData = data.trade_attribution || null;
      _renderAnalysisTradeTable(_analysisTradeData);
    }

    window.__loadAssetAnalysis = loadAssetAnalysis;

    function _redrawAllocationTheme() {
      if (_analysisOpenSymbol && _analysisRawBundle) _renderAssetAnalysisChart();
    }

    document.addEventListener('click', function(e) {
      if (e.target && e.target.id === 'closeAnalysis') {
        var panel = document.getElementById('assetAnalysisPanel');
        if (panel) panel.classList.add('hidden');
        _analysisOpenSymbol = null;
        renderAllocation();
        return;
      }
      var rb = e.target.closest && e.target.closest('.analysis-range-btn[data-ar]');
      if (rb) {
        _analysisRange = rb.dataset.ar;
        document.querySelectorAll('.analysis-range-btn').forEach(function(b) {
          b.classList.toggle('is-active', b.dataset.ar === _analysisRange);
        });
        if (_analysisRawBundle) _renderAssetAnalysisChart();
      }
    });

const gmAssets = ['QLD','QQQM','BRK.B','IAU','BOXX','现金'];
const gmAssetNames = { QLD:'2x 纳指杠杆', QQQM:'纳指 100 核心', 'BRK.B':'伯克希尔价值锚', IAU:'黄金抗通胀锚', BOXX:'短债现金等价', '现金':'美元纯现金' };
const gmColors = ['#3B2E68','#6D5BD0','#0D7A5F','#D97706','#0284C7','#94A3B8'];
let gmSnapshot, gmMonitorTarget = null, gmPreviewMonitor = true, allocationRequest = 0;

function gmText(x) {
  const span = document.createElement('span');
  span.textContent = x ?? '—';
  return span.innerHTML;
}
function gmPercent(x) {
  return Number.isFinite(x) ? (100*x).toFixed(2)+'%' : '—';
}
function gmTarget(snap) {
  const w = snap?.weights;
  return Array.isArray(w) && w.length===5 && w.every(n=>Number.isFinite(n)&&n>=0)
    && Math.abs(w.reduce((a,b)=>a+b,0)-1)<1e-8 ? w : null;
}
function gmPie(values, label, centerLabel, centerVal, accentColor) {
  let end=0;
  const stops=values.map((v,i)=>{
    const start=end;
    end+=Math.max(0, v||0);
    return gmColors[i%gmColors.length]+' '+start+'% '+end+'%';
  });
  const valid=end>0 && values.every(v=>Number.isFinite(v)&&v>=0);
  return '<div class="text-center">'
    + (valid
      ? '<div class="relative w-[124px] h-[124px] mx-auto"><div class="ring" role="img" aria-label="'+label+'" style="margin:0;background:conic-gradient('+stops.join(',')+')"></div>'
        + '<div class="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"><span class="text-[11px]" style="color:'+(accentColor||'var(--tf-text3)')+';">'+centerLabel+'</span><span class="tf-num text-sm font-bold" style="color:'+(accentColor||'var(--tf-text1)')+';">'+centerVal+'</span></div></div>'
      : '<div class="w-[124px] h-[124px] mx-auto rounded-full border-2 border-dashed flex items-center justify-center text-xs" style="border-color:var(--tf-border-strong);color:var(--tf-text3);">等待定档</div>')
    + '<div class="text-xs font-semibold mt-1.5" style="color:'+(accentColor||'var(--tf-text1)')+';">'+label+'</div></div>';
}

function renderAllocation() {
  const root = _$('gm-allocation');
  if (!root) return;
  const confirmedTarget = gmTarget(gmSnapshot);
  const isPrePreview = !confirmedTarget && !gmSnapshot && gmPreviewMonitor && gmTarget(gmMonitorTarget);
  const target = confirmedTarget || (isPrePreview ? gmTarget(gmMonitorTarget) : null);
  const rows = gmAssets.map(symbol => allocationList.find(r => r.symbol === symbol) || { symbol, pct: 0, amount: 0 })
    .concat(allocationList.filter(r => !gmAssets.includes(r.symbol)));
  const total = rows.reduce((sum, r) => sum + (r.amount || 0), 0);
  var hasAmounts = total > 0;
  const actual = rows.map(function(r){ return hasAmounts ? (r.amount / total * 100) : Number(r.pct || 0); });
  const goal = rows.map((_, i) => (target?.[i] || 0) * 100);
  const valid = Boolean(target) && actual.some(v => v > 0);
  const drift = actual.slice(0, 5).reduce((sum, v, i) => sum + Math.abs(v - goal[i]), 0);
  const exposure = 2 * actual[0] + actual[1];
  const targetExposure = target ? (2 * goal[0] + goal[1]) : null;
  const riskActualPct = actual.slice(0, 4).reduce((s, v) => s + v, 0);
  const riskGoalPct = target ? goal.slice(0, 4).reduce((s, v) => s + v, 0) : 0;
  const hide = window.__isCloudMode || window.__sensitiveHidden;
  const overDeadband = valid && drift >= 8;

  const preToggle = (!confirmedTarget && !gmSnapshot && gmTarget(gmMonitorTarget))
    ? '<label class="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer" style="background:var(--tf-brand-soft);color:var(--tf-brand);border:1px solid var(--tf-brand);">'
      + '<input type="checkbox" id="chkPreviewMonitorTarget" ' + (gmPreviewMonitor ? 'checked' : '') + ' />'
      + '预切盘期：预览监控候选档 (' + gmText(gmMonitorTarget.gear) + ') 目标权重</label>'
    : (confirmedTarget
      ? '<span class="text-xs px-2.5 py-1 rounded font-semibold" style="background:var(--tf-pos-bg);color:var(--tf-pos);">已绑定 ' + gmText(gmSnapshot?.as_of) + ' 正式定档 ' + gmText(gmSnapshot?.gear) + '</span>'
      : '');

  root.innerHTML =
    '<div class="flex flex-wrap items-center justify-between gap-3 mb-4">'
    + '<div class="flex flex-wrap items-center gap-2"><h2 class="text-lg font-bold tracking-tight" style="color:var(--tf-text1);">资产配置与死区监控</h2>'
    + '<span class="text-xs tf-num" style="color:var(--tf-text3);">行情基准日 ' + gmText(allocationDataAsOf || null) + '</span></div>'
    + preToggle + '</div>'

    // 3 Compliance & Drift Summary Cards
    + '<div class="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">'
    + '<div class="tf-card p-3.5" style="border-left:3.5px solid ' + (overDeadband ? 'var(--tf-warn)' : 'var(--tf-pos)') + ';">'
    + '<div class="flex justify-between items-center text-xs"><span class="font-semibold" style="color:var(--tf-text3);">五资产总漂移 ΔW = Σ|目标 − 实际|</span>'
    + '<span class="px-2 py-0.5 rounded-full font-semibold" style="background:' + (valid ? (overDeadband ? 'var(--tf-warn-bg);color:var(--tf-warn)' : 'var(--tf-pos-bg);color:var(--tf-pos)') : 'var(--tf-subtle);color:var(--tf-text3)') + ';">' + (valid ? (overDeadband ? '越界待调仓' : '8% 死区内') : '待定档') + '</span></div>'
    + '<div class="tf-num text-xl font-bold mt-1">总漂移 ' + (valid ? drift.toFixed(2) + '%' : '—') + '</div>'
    + '<div class="text-xs mt-1" style="color:var(--tf-text2);">不除以 2 · 固定调仓死区阈值 8.00%</div></div>'

    + '<div class="tf-card p-3.5" style="border-left:3.5px solid var(--tf-brand);">'
    + '<div class="flex justify-between items-center text-xs"><span class="font-semibold" style="color:var(--tf-text3);">纳指名义敞口 (2×QLD + QQQM)</span>'
    + '<span class="px-2 py-0.5 rounded-full font-semibold" style="background:var(--tf-subtle);color:var(--tf-text2);">' + (actual[0] > 0.05 ? '含杠杆' : '零杠杆态') + '</span></div>'
    + '<div class="tf-num text-xl font-bold mt-1">' + exposure.toFixed(2) + '%</div>'
    + '<div class="text-xs mt-1" style="color:var(--tf-text2);">' + (targetExposure != null ? ('目标名义敞口：' + targetExposure.toFixed(2) + '%') : '正式定档后对比目标敞口') + '</div></div>'

    + '<div class="tf-card p-3.5" style="border-left:3.5px solid ' + (actual[0] > 40 ? 'var(--tf-warn)' : 'var(--tf-pos)') + ';">'
    + '<div class="flex justify-between items-center text-xs"><span class="font-semibold" style="color:var(--tf-text3);">QLD 主动上限监控 (MAX 40%)</span>'
    + '<span class="px-2 py-0.5 rounded-full font-semibold" style="background:' + (actual[0] > 40 ? 'var(--tf-warn-bg);color:var(--tf-warn)' : 'var(--tf-pos-bg);color:var(--tf-pos)') + ';">' + (actual[0] > 40 ? '自然超限' : 'OK 未超限') + '</span></div>'
    + '<div class="tf-num text-xl font-bold mt-1">' + actual[0].toFixed(2) + '% / 40.00%</div>'
    + '<div class="text-xs mt-1" style="color:var(--tf-text2);">' + (actual[0] > 40 ? '自然漂移超限，不单独触发交易' : '未超限 · 主动买入不超过 40%') + '</div></div>'
    + '</div>'

    + (rows.some(r => r.amount < 0) ? '<div class="note mb-4" role="alert">数据待核实 · 账户存在负余额，暂停执行。下表保留账本实际值。</div>' : '')
    + (!target ? '<div class="note-subtle mb-4">' + (gmSnapshot ? '数据待核实 · 正式定档异常' : '尚无有效定档，正式目标和偏离将在定档后展示') + '</div>' : '')

    // Dual Rings + Holdings Blotter Side by Side
    + '<div class="grid grid-cols-1 lg:grid-cols-12 gap-4">'
    + '<div class="tf-card p-4 lg:col-span-4 flex flex-col justify-between">'
    + '<h3 class="text-sm font-bold mb-2" style="color:var(--tf-text1);">当前实际持仓 vs ' + (isPrePreview ? (gmText(gmMonitorTarget.gear) + ' 预计目标') : '正式目标') + '</h3>'
    + '<div class="grid grid-cols-2 gap-2 items-center my-2">'
    + gmPie(actual, '当前持仓', '风险仓', riskActualPct.toFixed(1) + '%', '')
    + gmPie(goal, isPrePreview ? (gmMonitorTarget.gear + ' 预计目标') : '正式目标', '目标风险', riskGoalPct.toFixed(1) + '%', 'var(--tf-brand)')
    + '</div>'
    + '<div class="text-[11px] mt-2 pt-2 border-t" style="border-color:var(--tf-border);color:var(--tf-text3);">下方图例为当前实际持仓占比</div>'
    + '<div class="grid grid-cols-3 gap-1.5 text-[11px] tf-num mt-1" style="color:var(--tf-text2);">'
    + rows.map((r, i) => '<span class="flex items-center gap-1 truncate"><span class="w-2 h-2 rounded-full shrink-0" style="background:' + gmColors[i % 6] + ';"></span>' + (r.symbol === '现金' ? '纯现金' : gmText(r.symbol)) + ' ' + actual[i].toFixed(1) + '%</span>').join('')
    + '</div></div>'

    + '<div class="tf-card p-4 lg:col-span-8">'
    + '<div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">'
    + '<h3 class="text-sm font-bold" style="color:var(--tf-text1);">五资产与纯现金持仓账本（点击证券行展开走势与买卖点）</h3>'
    + '<span class="text-xs" style="color:var(--tf-text3);">零持仓目标保留展示 · 纯现金仅作分母</span></div>'
    + '<div class="overflow-x-auto rounded-lg" style="border:1px solid var(--tf-border);"><table class="gm-table">'
    + '<thead><tr><th>资产</th><th style="text-align:right">实际</th><th style="text-align:right">目标</th><th style="text-align:right">偏离</th><th style="text-align:center">±8% 死区标尺<div style="font-size:10px;font-weight:400;color:var(--tf-text3);">−8% | 0 | +8%</div></th><th style="text-align:right">最新价</th><th class="cloud-hide-col" style="text-align:right">股数</th><th class="cloud-hide-col" style="text-align:right">市值</th></tr></thead>'
    + '<tbody>' + rows.map((r, i) => {
      const isCash = r.symbol === '现金';
      const diff = (!isCash && valid) ? (actual[i] - goal[i]) : null;
      const over = diff != null && Math.abs(diff) >= 8;
      const barPct = diff != null ? Math.min(48, Math.abs(diff) * 2.4) : 0;
      const isSel = !isCash && _analysisOpenSymbol && (_analysisOpenSymbol === (r.sourceSymbol || r.symbol) || _analysisOpenSymbol === r.symbol);
      return '<tr class="' + (isSel ? 'is-selected' : '') + '">'
        + '<td style="white-space:nowrap">' + (isCash
          ? '<span class="inline-block w-12 text-center py-0.5 rounded font-bold mr-1.5 text-[11px]" style="background:#94A3B82B;color:var(--tf-text2);">纯现金</span><span style="color:var(--tf-text2);">美元现金</span>'
          : '<button type="button" class="gm-row-btn" data-row="' + i + '"><span class="inline-block w-12 text-center py-0.5 rounded font-bold mr-1.5 text-[11px]" style="background:' + gmColors[i % 6] + '1f;color:' + gmColors[i % 6] + ';">' + gmText(r.symbol) + '</span><span style="font-weight:500;color:var(--tf-text2);">' + gmText(gmAssetNames[r.symbol] || '') + '</span></button>')
        + '</td>'
        + '<td style="text-align:right;font-weight:700">' + actual[i].toFixed(2) + '%</td>'
        + '<td style="text-align:right;color:var(--tf-text2)">' + (isCash ? '—' : (target ? goal[i].toFixed(2) + '%' : '—')) + '</td>'
        + '<td style="text-align:right;font-weight:700;color:' + (diff == null ? 'var(--tf-text3)' : (over ? 'var(--tf-warn)' : 'var(--tf-text1)')) + '">' + (isCash ? '仅计分母' : (valid ? _pct(diff) : '—')) + '</td>'
        + '<td>' + (isCash
          ? '<div class="text-center text-[11px]" style="color:var(--tf-text2);">无归因入口</div>'
          : '<div class="drift-track"><div class="drift-tick-l"></div><div class="drift-tick-c"></div><div class="drift-tick-r"></div>'
            + (valid && Math.abs(diff) > 0.05 ? '<div class="drift-fill" style="background:' + (over ? 'var(--tf-warn)' : 'var(--tf-brand)') + ';' + (diff > 0 ? ('left:50%;width:' + barPct + '%') : ('left:' + (50 - barPct) + '%;width:' + barPct + '%')) + '"></div>' : '')
            + '</div>')
        + '</td>'
        + '<td style="text-align:right">' + (r.price != null ? '$' + Number(r.price).toFixed(2) : '—') + '</td>'
        + '<td class="cloud-hide-col" style="text-align:right;color:var(--tf-text2)">' + (isCash ? '—' : (hide ? '***' : gmText(r.shares))) + '</td>'
        + '<td class="cloud-hide-col" style="text-align:right;font-weight:600">' + (hide ? '***' : _usd(r.amount)) + '</td>'
        + '</tr>';
    }).join('') + '</tbody></table></div></div></div>';

  const chk = root.querySelector('#chkPreviewMonitorTarget');
  if (chk) chk.onchange = () => { gmPreviewMonitor = chk.checked; renderAllocation(); };
  root.querySelectorAll('[data-row]').forEach(b => b.onclick = () => loadAssetAnalysis(rows[b.dataset.row].sourceSymbol || rows[b.dataset.row].symbol));
}

async function loadAllocation() {
  const id = ++allocationRequest;
  const root = _$('gm-allocation');
  if (root) root.textContent = '加载配置…';
  const [data, history] = await Promise.all([apiGet('/api/allocation'), apiGet('/api/gmas/signal-history')]);
  if (id !== allocationRequest) return;
  if (!Array.isArray(data?.rows) || !Array.isArray(history?.entries) ||
      data.rows.some(r => !Number.isFinite(r?.pct) || (!window.__isCloudMode &&
        (!Number.isFinite(r.amount) || (r.shares > 0 && !(r.price > 0)))))) {
    allocationList = [];
    allocationTotalValue = null;
    gmSnapshot = null;
    if (root) root.textContent = '数据待核实 · 配置加载失败，请重新进入';
    return;
  }
  gmSnapshot = history.entries.at(-1);
  if (!gmSnapshot) {
    const sig = gmSignalsCache || await apiGet('/api/gmas/signals');
    if (id !== allocationRequest) return;
    if (sig && sig.quality) { gmSignalsCache = sig; gmMonitorTarget = sig.monitor; }
  }
  const merged = new Map();
  for (const row of data.rows) {
    const symbol = row.symbol === 'BRK-B' ? 'BRK.B' : row.symbol;
    const prior = merged.get(symbol);
    if (!prior) merged.set(symbol, { ...row, symbol, sourceSymbol: row.symbol });
    else for (const key of ['amount', 'shares', 'pct']) {
      prior[key] = prior[key] == null || row[key] == null ? null : prior[key] + row[key];
    }
  }
  allocationList = [...merged.values()];
  allocationTotalValue = data.total_value != null ? Number(data.total_value) : null;
  allocationDataAsOf = data.data_as_of;
  updateGlobalStatusBar({ dataAsOf: gmText(allocationDataAsOf) });
  renderAllocation();
  // 真实账户默认展开 QQQM 单标的走势与买卖点（不影响仅含 BOXX/现金的测试夹具）
  if (!_analysisOpenSymbol && allocationList.some(r => r.symbol === 'QQQM' && r.pct > 0)) {
    loadAssetAnalysis('QQQM', { forceOpen: true, noScroll: true });
  }
}
