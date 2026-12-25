    function toggleSensitive() {
      if (window.__isCloudMode) return;
      window.__sensitiveHidden = !window.__sensitiveHidden;
      var label = window.__sensitiveHidden ? '显示敏感信息' : '一键隐藏';
      document.querySelectorAll('.btn-toggle-sensitive').forEach(function(b) { b.textContent = label; });
      refreshAllViews();
    }
    function refreshAllViews() {
      renderAllocation();
      if (_analysisTradeData) _renderAnalysisTradeTable(_analysisTradeData);
      renderFundTable();
      renderTradesTable();
      try { renderTradeCalendar(trades.filter(inLedgerEra)); }
      catch (e) { console.error('renderTradeCalendar 失败（已隔离）:', e); }
      buildReturnsChart(currentPeriod);
      if (_driverData) renderStrategyDriver(_driverData);
      if (_driverActiveKey) _renderDriverDetail(_driverActiveKey);
      loadTradeSummary();
      loadSignals();
      __lazyLoaded.signals = true;
      var stressBlock = document.getElementById('stressResultBlock');
      if (stressBlock && !stressBlock.classList.contains('hidden')) loadStressTest();
      var activeRevBtn = document.querySelector('.review-period-btn.review-period-active');
      loadStrategyReview(activeRevBtn ? activeRevBtn.dataset.rp : 'all');
      __lazyLoaded.review = true;
    }

    // ========== 资产盈亏归因分析 ==========
    var chartAssetAnalysis = null;
    var _analysisOpenSymbol = null;
    var _analysisTradeData = null;

    function _renderAnalysisTradeTable(rows) {
      var tableEl = document.getElementById('analysisTradeTable');
      if (!tableEl || !rows || !rows.length) { if (tableEl) tableEl.innerHTML = ''; return; }
      var hide = window.__sensitiveHidden;
      var totalPnl = rows.reduce(function(s, r) { return s + r.pnl; }, 0);
      var typeColors = {'投弹': '#BFA960', '月投': '#4A3D7C', '现金管理': '#2d8a5e'};
      var typeOrder = ['月投', '投弹', '现金管理'];
      var byType = {};
      rows.forEach(function(r) {
        var k = r.type_label;
        if (!byType[k]) byType[k] = {pnl: 0, count: 0};
        byType[k].pnl += r.pnl;
        byType[k].count++;
      });
      var summaryHtml = '<div class="flex flex-wrap gap-3 mb-3">';
      typeOrder.forEach(function(k) {
        if (!byType[k]) return;
        var v = byType[k];
        var pc = v.pnl >= 0 ? '#0d9488' : '#dc2626';
        var pnlStr = hide ? '***' : (v.pnl>=0?'+$':'−$')+Math.abs(v.pnl).toFixed(2);
        summaryHtml += '<div class="flex items-center gap-2 text-xs"><div style="width:8px;height:8px;border-radius:50%;background:'+(typeColors[k]||'#8A9199')+';"></div><span style="color:var(--benchmark-gray);">'+k+' '+v.count+'笔</span><span style="font-weight:600;color:'+pc+';">'+pnlStr+'</span></div>';
      });
      var tpc = totalPnl >= 0 ? '#0d9488' : '#dc2626';
      var totalStr = hide ? '***' : (totalPnl>=0?'+$':'−$')+Math.abs(totalPnl).toFixed(2);
      summaryHtml += '<div class="flex items-center gap-1 text-xs ml-auto"><span style="color:var(--benchmark-gray);">合计</span><span style="font-weight:700;color:'+tpc+';">'+totalStr+'</span></div>';
      summaryHtml += '</div>';
      var tblHtml = summaryHtml + '<div style="overflow-x:auto;"><table class="w-full text-xs"><thead><tr style="border-bottom:1px solid rgba(138,145,153,0.2);">'
        + '<th class="py-1.5 text-left" style="color:var(--benchmark-gray);">日期</th>'
        + '<th class="py-1.5 text-center" style="color:var(--benchmark-gray);">类型</th>'
        + '<th class="py-1.5 text-right" style="color:var(--benchmark-gray);">买入价</th>'
        + '<th class="py-1.5 text-right" style="color:var(--benchmark-gray);">现价</th>'
        + '<th class="py-1.5 text-right" style="color:var(--benchmark-gray);">股数</th>'
        + '<th class="py-1.5 text-right" style="color:var(--benchmark-gray);">盈亏</th>'
        + '<th class="py-1.5 text-right" style="color:var(--benchmark-gray);">收益率</th>'
        + '</tr></thead><tbody>';
      rows.forEach(function(r) {
        var pc = r.pnl >= 0 ? '#0d9488' : '#dc2626';
        var tc = typeColors[r.type_label] || '#8A9199';
        tblHtml += '<tr style="border-bottom:1px solid rgba(138,145,153,0.08);">'
          + '<td class="py-1.5">'+r.date+'</td>'
          + '<td class="py-1.5 text-center"><span class="px-1.5 py-0.5 rounded text-xs" style="background:'+tc+'22;color:'+tc+';">'+r.type_label+'</span></td>'
          + '<td class="py-1.5 text-right">$'+r.buy_price.toFixed(2)+'</td>'
          + '<td class="py-1.5 text-right">$'+r.current_price.toFixed(2)+'</td>'
          + '<td class="py-1.5 text-right">'+(hide ? '***' : r.shares)+'</td>'
          + '<td class="py-1.5 text-right font-medium" style="color:'+pc+';">'+(hide ? '***' : (r.pnl>=0?'+$':'−$')+Math.abs(r.pnl).toFixed(2))+'</td>'
          + '<td class="py-1.5 text-right" style="color:'+(r.return_pct < 0 ? '#dc2626' : pc)+';">'+(r.return_pct>=0?'+':'')+r.return_pct+'%</td>'
          + '</tr>';
      });
      tblHtml += '</tbody></table></div>';
      tableEl.innerHTML = tblHtml;
    }

    async function loadAssetAnalysis(symbol) {
      var panel = document.getElementById('assetAnalysisPanel');
      if (!panel) return;

      // 再次点击同一标的 → 收起
      if (_analysisOpenSymbol === symbol && !panel.classList.contains('hidden')) {
        panel.classList.add('hidden');
        _analysisOpenSymbol = null;
        return;
      }

      var titleEl = document.getElementById('analysisTitle');
      var phEl = document.getElementById('chartAnalysisPlaceholder');
      var metricsEl = document.getElementById('analysisMetrics');
      if (titleEl) titleEl.textContent = symbol + ' 盈亏归因分析';
      if (phEl) { phEl.style.display = 'flex'; phEl.textContent = '加载中…'; }
      if (metricsEl) metricsEl.innerHTML = '';
      panel.classList.remove('hidden');
      _analysisOpenSymbol = symbol;
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });

      var data = await apiGet('/api/asset-analysis/' + encodeURIComponent(symbol));
      if (_analysisOpenSymbol !== symbol) return;
      if (!data || data.error) {
        if (phEl) phEl.textContent = data ? data.error : '请求失败';
        return;
      }

      // --- 准备数据 ---
      var labels = data.price_series.map(function(p) { return p.date.slice(5); });
      var fullDates = data.price_series.map(function(p) { return p.date; });
      var priceData = data.price_series.map(function(p) { return p.close; });
      var hideCost = window.__isCloudMode || window.__sensitiveHidden || !Array.isArray(data.cost_series);
      var costData = hideCost ? [] : data.cost_series.map(function(c) { return c.vwac; });

      // 散点数据：用标签字符串作为 x，确保散点精确对齐日期轴
      var dateToLabel = {};
      data.price_series.forEach(function(p, i) { dateToLabel[p.date] = labels[i]; });

      // 在 price 数组中按日期插入散点值，其余位为 null（使散点精确落在对应日期上）
      var toundanLine = new Array(labels.length).fill(null);
      var dingtouLine = new Array(labels.length).fill(null);
      var toundanMeta = {};
      var dingtouMeta = {};
      (data.buy_points || []).forEach(function(bp) {
        var idx = fullDates.indexOf(bp.date);
        if (idx < 0) return;
        var meta = { date: bp.date, shares: bp.shares, label: bp.label || bp.type, type: bp.type, price: bp.price };
        if (bp.type === '投弹') {
          toundanLine[idx] = bp.price;
          toundanMeta[idx] = meta;
        } else {
          dingtouLine[idx] = bp.price;
          dingtouMeta[idx] = meta;
        }
      });

      // --- Chart.js ---
      if (phEl) phEl.style.display = 'none';
      var ctx = document.getElementById('chartAssetAnalysis');
      if (!ctx) return;
      if (chartAssetAnalysis) chartAssetAnalysis.destroy();

      chartAssetAnalysis = new Chart(ctx, {
        type: 'line',
        data: {
          labels: labels,
          datasets: [
            {
              label: symbol + ' 价格',
              data: priceData,
              borderColor: '#4A3D7C',
              backgroundColor: 'rgba(74,61,124,0.04)',
              fill: hideCost ? false : { target: 1, above: 'rgba(13,148,136,0.12)', below: 'rgba(220,38,38,0.10)' },
              tension: 0.3, borderWidth: 2, pointRadius: 0, order: 2,
            },
            {
              label: '平均成本 (VWAC)', hidden: hideCost,
              data: costData,
              borderColor: '#BFA960',
              borderDash: [6, 3],
              borderWidth: 1.5, pointRadius: 0, fill: false, order: 3,
              spanGaps: false,
            },
            {
              label: '投弹加仓',
              data: toundanLine,
              borderColor: 'transparent',
              backgroundColor: '#dc2626',
              pointStyle: 'triangle', pointRadius: 8, pointHoverRadius: 10,
              showLine: false, order: 1,
              _meta: toundanMeta,
            },
            {
              label: '定投加仓',
              data: dingtouLine,
              borderColor: 'transparent',
              backgroundColor: '#4A3D7C',
              pointStyle: 'circle', pointRadius: 5, pointHoverRadius: 7,
              showLine: false, order: 1,
              _meta: dingtouMeta,
            },
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { intersect: false, mode: 'nearest' },
          plugins: {
            legend: { position: 'top', labels: { filter: item => !hideCost || item.datasetIndex !== 1, color: '#2d2a3e', usePointStyle: true, font: { size: 11 } } },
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
            x: { grid: { display: false }, ticks: { color: '#8A9199', maxTicksLimit: 12, font: { size: 10 } } },
            y: { grid: { color: 'rgba(138,145,153,0.15)' }, ticks: { color: '#8A9199' } }
          }
        }
      });

      // --- 性能指标卡片 ---
      if (metricsEl && data.metrics) {
        var m = data.metrics;
        if (hideCost || m.avg_cost == null || m.yoc_pct == null) {
          metricsEl.textContent = '现价 $' + m.current_price + ' · 持仓成本已隐藏';
        } else {
        var yocColor = m.yoc_pct >= 0 ? '#0d9488' : '#dc2626';
        var ddColor = m.max_drawdown_pct < 0 ? '#dc2626' : '#0d9488';
        var ddPeriod = m.max_drawdown_period ? m.max_drawdown_period.start + ' ~ ' + m.max_drawdown_period.end : '--';

        var alphaHtml = '';
        if (m.strategy_alpha) {
          var keys = Object.keys(m.strategy_alpha);
          alphaHtml = keys.map(function(k) {
            var v = m.strategy_alpha[k];
            var ac = v >= 0 ? '#0d9488' : '#dc2626';
            return '<div class="flex justify-between text-xs"><span>' + k + '</span><span style="color:'+ac+';font-weight:600;">' + (v>=0?'+':'') + v + '%</span></div>';
          }).join('');
        } else {
          alphaHtml = '<div class="text-xs" style="color:var(--benchmark-gray);">暂无数据</div>';
        }

        metricsEl.innerHTML =
          '<div class="rounded-xl p-4" style="background:var(--light-purple-bg);"><div class="text-xs" style="color:var(--benchmark-gray);">Yield on Cost</div><div class="text-2xl font-bold mt-1" style="color:'+yocColor+';">' + (m.yoc_pct>=0?'+':'') + m.yoc_pct + '%</div><div class="text-xs mt-1" style="color:var(--benchmark-gray);">均价 $'+Number(m.avg_cost).toFixed(2)+' → 现价 $'+m.current_price+'</div></div>'
          + '<div class="rounded-xl p-4" style="background:var(--light-purple-bg);"><div class="text-xs" style="color:var(--benchmark-gray);">策略贡献度 (Alpha)</div><div class="mt-2">' + alphaHtml + '</div><div class="text-xs mt-2" style="color:var(--benchmark-gray);">买入价 vs 后30日均价</div></div>'
          + '<div class="rounded-xl p-4" style="background:var(--light-purple-bg);"><div class="text-xs" style="color:var(--benchmark-gray);">最大持仓压力</div><div class="text-2xl font-bold mt-1" style="color:'+ddColor+';">' + m.max_drawdown_pct + '%</div><div class="text-xs mt-1" style="color:var(--benchmark-gray);">' + ddPeriod + '</div></div>';
        }
      }

      // --- 交易归因明细表格 ---
      _analysisTradeData = data.trade_attribution || null;
      _renderAnalysisTradeTable(_analysisTradeData);
    }

    window.__loadAssetAnalysis = loadAssetAnalysis;

    // 收起按钮
    document.addEventListener('click', function(e) {
      if (e.target && e.target.id === 'closeAnalysis') {
        var panel = document.getElementById('assetAnalysisPanel');
        if (panel) panel.classList.add('hidden');
        _analysisOpenSymbol = null;
      }
    });

const gmAssets = ['QLD','QQQM','BRK.B','IAU','BOXX','现金'];
const gmColors = ['#574389','#967cd7','#227975','#c69b3b','#537ca8','#c2c6ce'];
let gmSnapshot, allocationRequest = 0;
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
function gmPie(values,label) {
  let end=0;
  const stops=values.map((v,i)=>{
    const start=end;
    end+=v;
    return gmColors[i%gmColors.length]+' '+start+'% '+end+'%';
  });
  const valid=end>0 && values.every(v=>Number.isFinite(v)&&v>=0);
  return '<div style="text-align:center">'+label+(valid?
    '<div class="ring" role="img" aria-label="'+label+'" style="background:conic-gradient('+stops.join(',')+')"></div>':
    '<p>暂无可绘制比例</p>')+'</div>';
}
function renderAllocation() {
  const target=gmTarget(gmSnapshot);
  const rows=gmAssets.map(symbol=>allocationList.find(r=>r.symbol===symbol)||{symbol,pct:0,amount:0})
    .concat(allocationList.filter(r=>!gmAssets.includes(r.symbol)));
  const total=rows.reduce((sum,r)=>sum+(r.amount||0),0);
  var hasAmounts = total > 0;
  const actual=rows.map(function(r){ return hasAmounts ? (r.amount / total * 100) : Number(r.pct || 0); });
  const goal=rows.map((_,i)=>(target?.[i]||0)*100);
  const valid=target && actual.some(v=>v>0);
  const drift=actual.slice(0,5).reduce((sum,v,i)=>sum+Math.abs(v-goal[i]),0);
  const root=_$('gm-allocation');
  root.innerHTML=`<h2>资产配置</h2>行情日 ${gmText(allocationDataAsOf||null)} · 正式定档 ${gmText(gmSnapshot?.as_of)} ${gmText(gmSnapshot?.gear)}
    <article><div class="pair">${gmPie(actual,'当前持仓')}${gmPie(goal,'正式目标')}</div>
    ${rows.some(r=>r.amount<0)?'<p role="alert">数据待核实 · 账户存在负余额，暂停执行。下表保留账本实际值。</p>':''}
    ${target?'':gmSnapshot?'数据待核实 · 正式定档异常':'尚无有效定档，正式目标和偏离将在定档后展示'}
    <table><thead><tr><th>资产</th><th>实际</th><th>目标</th><th>偏离</th></tr></thead><tbody>
    ${rows.map((r,i)=>`<tr><td><span style="color:${gmColors[i%6]}">●</span> ${r.symbol==='现金'?'纯现金':
      '<button data-row="'+i+'">'+gmText(r.symbol)+'</button>'}</td><td>${actual[i].toFixed(2)}%</td>
      <td>${target?goal[i].toFixed(2)+'%':'—'}</td><td>${valid?_pct(actual[i]-goal[i]):'—'}</td></tr>`).join('')}
    </tbody></table><p>总漂移 ${valid?drift.toFixed(2)+'%':'—'} · 纳指名义敞口 ${(2*actual[0]+actual[1]).toFixed(2)}%</p>
    <p class="note">QLD 主动上限 40% · ${actual[0]>40?'自然漂移超限，不单独触发交易':'未超限'}</p>
    <details><summary>持仓明细</summary>${rows.map(r=>gmText(r.symbol)+' · '+_usd(r.amount)+(r.price!=null?' · 单价 $'+Number(r.price).toFixed(2)+' · '+gmText(_m(r.shares))+' 股':'')).join('<br>')}</details></article>`;
  root.querySelectorAll('[data-row]').forEach(b=>b.onclick=()=>loadAssetAnalysis(rows[b.dataset.row].sourceSymbol||rows[b.dataset.row].symbol));
}
async function loadAllocation() {
  const id=++allocationRequest;
  _$('gm-allocation').textContent='加载配置…';
  const [data,history]=await Promise.all([apiGet('/api/allocation'),apiGet('/api/gmas/signal-history')]);
  if(id!==allocationRequest) return;
  if(!Array.isArray(data?.rows)||!Array.isArray(history?.entries)||
     data.rows.some(r=>!Number.isFinite(r?.pct)||(!window.__isCloudMode &&
        (!Number.isFinite(r.amount)||(r.shares>0 && !(r.price>0)))))){
    allocationList=[];
    gmSnapshot=null;
    _$('gm-allocation').textContent='数据待核实 · 配置加载失败，请重新进入';
    return;
  }
  gmSnapshot=history.entries.at(-1);
  const merged=new Map();
  for(const row of data.rows){
    const symbol=row.symbol==='BRK-B'?'BRK.B':row.symbol;
    const prior=merged.get(symbol);
    if(!prior) merged.set(symbol,{...row,symbol,sourceSymbol:row.symbol});
    else for(const key of ['amount','shares','pct']){
      prior[key]=prior[key]==null||row[key]==null?null:prior[key]+row[key];
    }
  }
  allocationList=[...merged.values()];
  allocationDataAsOf=data.data_as_of;
  updateGlobalStatusBar({dataAsOf:gmText(allocationDataAsOf)});
  renderAllocation();
}
