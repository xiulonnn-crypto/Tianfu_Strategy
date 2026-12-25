// ========== 收益概览：V2 冷石板 4 格个人财富锚点 + 仅 QQQ 基准同轴双窗格 + 五资产框架分布 ==========
    function formatPct(num) {
      if (num == null || isNaN(num)) return '--';
      var n = Number(num);
      return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(2) + '%';
    }
    function formatUsd(num) {
      if (num == null || isNaN(num)) return '--';
      var n = Number(num);
      return (n >= 0 ? '+$' : '−$') + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    var _PERIOD_BADGE_MAP = { '1d': '1D', '1m': 'MTD', '1y': 'YTD', '1y-roll': '1Y', '1y_roll': '1Y', 'since': 'ALL' };
    var _GMAS_ASSET_META = [
      { sym: 'QQQM', name: '纳指 100 核心', color: '#6D5BD0' },
      { sym: 'BRK.B', name: '伯克希尔价值锚', color: '#0D7A5F' },
      { sym: 'IAU', name: '黄金抗通胀锚', color: '#D97706' },
      { sym: 'BOXX', name: '短债现金等价', color: '#0284C7' },
      { sym: 'QLD', name: '2x 纳指杠杆', color: '#3B2E68' },
    ];

    function updateReturnsCards(cards) {
      if (!cards) return;
      var rk = periodToRiskKey(currentPeriod);
      var lbl = _PERIOD_BADGE_MAP[rk] || 'YTD';
      var c = cards[rk];
      var chartData = returnsOverview && returnsOverview.chart && returnsOverview.chart[rk];
      var qqqLast = (chartData && Array.isArray(chartData.qqq) && chartData.qqq.length) ? chartData.qqq[chartData.qqq.length - 1] : null;
      var hide = window.__isCloudMode || window.__sensitiveHidden;

      var navEl = document.getElementById('heroNavValue');
      var navSub = document.getElementById('heroNavSub');
      if (navEl) {
        if (hide) { navEl.textContent = '***'; }
        else if (allocationTotalValue != null && Number.isFinite(Number(allocationTotalValue))) {
          navEl.textContent = '$' + Number(allocationTotalValue).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        } else { navEl.textContent = '--'; }
      }
      if (navSub) {
        navSub.innerHTML = returnsOverview && returnsOverview.data_as_of
          ? '<span class="whitespace-nowrap">基准日 ' + returnsOverview.data_as_of + '</span> · <span class="whitespace-nowrap">含证券与纯现金</span>'
          : '含证券市值与美元纯现金';
      }

      var pnlLabel = document.getElementById('heroPnlLabel');
      var pnlEl = document.getElementById('heroPnlValue');
      if (pnlLabel) pnlLabel.textContent = lbl + ' 区间净盈亏';
      if (pnlEl) {
        if (hide) { pnlEl.textContent = '***'; pnlEl.style.color = 'var(--tf-text1)'; }
        else if (c && c.usd != null && Number.isFinite(Number(c.usd))) {
          pnlEl.textContent = formatUsd(c.usd);
          pnlEl.style.color = Number(c.usd) < 0 ? 'var(--tf-neg)' : 'var(--tf-pos)';
        } else { pnlEl.textContent = '--'; pnlEl.style.color = 'var(--tf-text1)'; }
      }

      var retLabel = document.getElementById('heroRetLabel');
      var retEl = document.getElementById('heroRetValue');
      var retSub = document.getElementById('heroRetSub');
      if (retLabel) retLabel.textContent = lbl + ' 区间收益率';
      if (retEl) {
        var pct = c && c.pct;
        retEl.textContent = formatPct(pct);
        retEl.style.color = (pct != null && pct < 0) ? 'var(--tf-neg)' : 'var(--tf-pos)';
      }
      if (retSub) {
        if (qqqLast != null && Number.isFinite(Number(qqqLast)) && c && c.pct != null) {
          var diff = Number(c.pct) - Number(qqqLast);
          retSub.innerHTML = '<span class="whitespace-nowrap">同期 QQQ ' + formatPct(qqqLast) + '</span> <span class="whitespace-nowrap">(超额 ' + formatPct(diff) + ')</span>';
          retSub.style.color = diff >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)';
        } else {
          retSub.textContent = '同期 QQQ --';
          retSub.style.color = 'var(--tf-text2)';
        }
      }

      updateHeroGearCard();
    }

    function updateHeroGearCard() {
      var valEl = document.getElementById('heroGearValue');
      var subEl = document.getElementById('heroGearSub');
      if (!valEl) return;
      var qldPct = 0, qqqmPct = 0;
      if (Array.isArray(allocationList) && allocationList.length) {
        var totalAmt = allocationList.reduce(function(s, r) { return s + (Number(r.amount) || 0); }, 0);
        allocationList.forEach(function(r) {
          var sym = r.symbol === 'BRK-B' ? 'BRK.B' : r.symbol;
          var pct = totalAmt > 0 ? (Number(r.amount || 0) / totalAmt * 100) : Number(r.pct || 0);
          if (sym === 'QLD') qldPct = pct;
          if (sym === 'QQQM') qqqmPct = pct;
        });
      }
      var hasAlloc = Array.isArray(allocationList) && allocationList.length > 0;
      var exposureTxt = hasAlloc ? (2 * qldPct + qqqmPct).toFixed(1) + '%' : '--';
      var gearTxt = '--';
      var noteTxt = '名义敞口 = 2×QLD + QQQM';
      if (gmSignalsCache) {
        if (gmSignalsCache.confirmed && gmSignalsCache.confirmed.gear) {
          gearTxt = '正式 ' + gmSignalsCache.confirmed.gear;
          noteTxt = '已定档 ' + (gmSignalsCache.confirmed.as_of || '') + ' · 2×QLD + QQQM';
        } else if (gmSignalsCache.monitor && gmSignalsCache.monitor.gear) {
          gearTxt = '预计 ' + gmSignalsCache.monitor.gear;
          noteTxt = '预切盘监控候选 · 2×QLD + QQQM';
        }
      }
      valEl.innerHTML = '<span class="whitespace-nowrap">' + gearTxt + '</span><span style="color:var(--tf-text3);font-weight:400;">·</span><span class="whitespace-nowrap">' + exposureTxt + '</span>';
      if (subEl) subEl.textContent = noteTxt;
    }

    function buildReturnsChart(period) {
      try {
        var ph = document.getElementById('chartReturnsPlaceholder');
        if (typeof Chart === 'undefined') { if (ph) ph.style.display = 'flex'; return; }
        var chartKey = period === '1y-roll' ? '1y_roll' : period;
        var data = returnsOverview && returnsOverview.chart && returnsOverview.chart[chartKey]
          ? returnsOverview.chart[chartKey] : { labels: [], my: [], qqq: [], buy_markers: [] };
        var ctx = document.getElementById('chartReturns');
        if (!ctx) { if (ph) ph.style.display = 'flex'; return; }
        if (chartReturns) chartReturns.destroy();
        var hasChartData = (data.labels && data.labels.length) > 0;
        if (ph) ph.style.display = hasChartData ? 'none' : 'flex';

        var brandCol = _tfVar('--tf-brand', '#3B2E68');
        var tickCol = _tfVar('--tf-text3', '#64748B');
        var gridCol = _isDarkTheme() ? 'rgba(148,163,184,0.14)' : 'rgba(148,163,184,0.22)';
        var myArr = data.my || [];
        var qqqArr = data.qqq || [];
        var myLast = myArr.length ? myArr[myArr.length - 1] : null;
        var qqqLast = qqqArr.length ? qqqArr[qqqArr.length - 1] : null;
        var legP = document.getElementById('legendPortRet');
        var legQ = document.getElementById('legendQqqRet');
        if (legP) legP.textContent = '账户组合 (' + formatPct(myLast) + ')';
        if (legQ) legQ.textContent = 'QQQ 基准 (' + formatPct(qqqLast) + ')';

        var datasets = [
          {
            label: '账户组合', data: myArr,
            borderColor: brandCol,
            backgroundColor: _isDarkTheme() ? 'rgba(148,132,242,0.14)' : 'rgba(59,46,104,0.08)',
            fill: true, tension: 0.25, borderWidth: 2.2, pointRadius: 0,
          },
          {
            label: 'QQQ 基准', data: qqqArr,
            borderColor: '#2563EB', backgroundColor: 'transparent',
            fill: false, tension: 0.25, borderWidth: 1.7, pointRadius: 0,
          },
        ];

        var theoryChk = document.getElementById('accountTheory');
        if (theoryChk && theoryChk.checked && data.theory && data.theory.some(function(v) { return v != null; })) {
          datasets.push({
            label: 'GMAS 理论组合', data: data.theory,
            borderColor: '#DB2777', borderDash: [5, 3],
            pointRadius: 0, borderWidth: 1.6, fill: false,
          });
        }

        chartReturns = new Chart(ctx, {
          type: 'line',
          data: { labels: data.labels || [], datasets: datasets },
          options: {
            responsive: true, maintainAspectRatio: false,
            interaction: { intersect: false, mode: 'index' },
            plugins: {
              legend: { display: false },
              tooltip: {
                mode: 'index', intersect: false,
                filter: function(item) { return item.raw != null; },
                callbacks: {
                  label: function (c) {
                    return c.dataset.label + ': ' + (c.parsed.y != null ? Number(c.parsed.y).toFixed(2) : '--') + '%';
                  }
                }
              }
            },
            scales: {
              x: { grid: { display: false }, ticks: { color: tickCol, maxTicksLimit: 10, font: { size: 11 } } },
              y: { grid: { color: gridCol }, ticks: { color: tickCol, font: { size: 11 }, callback: function(v) { return v + '%'; } } }
            }
          }
        });
      } catch (err) {}
    }

    function setReturnsCardsNoData() {
      ['heroNavValue', 'heroPnlValue', 'heroRetValue', 'heroGearValue'].forEach(function (id) {
        var el = document.getElementById(id);
        if (el) el.textContent = '--';
      });
    }
    function periodToRiskKey(p) { return p === '1y-roll' ? '1y_roll' : (p || '1y'); }

    // ===== Drawdown 图表（同轴对齐 QQQ 基准）=====
    var chartDrawdown = null;
    function buildDrawdownChart(risk) {
      var ph = document.getElementById('chartDrawdownPlaceholder');
      var ctx = document.getElementById('chartDrawdown');
      if (!ctx || typeof Chart === 'undefined') { if (ph) ph.style.display = 'flex'; return; }
      if (chartDrawdown) chartDrawdown.destroy();
      var ds = risk && risk.drawdown_series;
      var hasData = ds && ds.labels && ds.labels.length > 0;
      if (ph) ph.style.display = hasData ? 'none' : 'flex';
      if (!hasData) return;
      var negCol = _tfVar('--tf-neg', '#C83333');
      var tickCol = _tfVar('--tf-text3', '#64748B');
      var datasets = [{
        label: '组合回撤 %', data: ds.values,
        borderColor: negCol,
        backgroundColor: _isDarkTheme() ? 'rgba(248,113,113,0.16)' : 'rgba(200,51,51,0.13)',
        fill: true, tension: 0.2, borderWidth: 1.6, pointRadius: 0, order: 1
      }];
      var chartKey = currentPeriod === '1y-roll' ? '1y_roll' : currentPeriod;
      var chartData = returnsOverview && returnsOverview.chart && returnsOverview.chart[chartKey];
      var seriesKey = 'qqq';
      if (seriesKey && chartData && Array.isArray(chartData[seriesKey]) && chartData[seriesKey].length) {
        var peak = 100;
        // Legacy static series omitted the anchor. M4 already carries it.
        var comparisonValues = [0].concat(chartData[seriesKey]);
        if (chartData[seriesKey].length !== ds.labels.length - 1) comparisonValues = chartData[seriesKey];
        var values = comparisonValues.slice(0, ds.labels.length).map(function(v) {
          if (v == null) return null;
          peak = Math.max(peak, 100 + v);
          return Math.round(((100 + v) / peak - 1) * 10000) / 100;
        });
        datasets.push({
          label: 'QQQ 基准回撤 %', data: values,
          borderColor: '#2563EB', backgroundColor: 'transparent',
          fill: false, tension: 0.2, borderWidth: 1.4, borderDash: [4, 3], pointRadius: 0, order: 0
        });
      }
      if (false && chartData) {
        function drawdown(values) {
          var peak = 100;
          function withAnchor(values) {
            if (!values || values.length !== ds.labels.length - 1) return values || [];
            return [0].concat(values || []).slice(0, ds.labels.length);
          }
          return withAnchor(values).map(function(v) { if (v == null) return null; peak = Math.max(peak, 100 + v); return Math.round(((100 + v) / peak - 1) * 10000) / 100; });
        }
        datasets.push({ label: 'QQQ 基准回撤 %', data: drawdown(chartData.qqq), borderColor: '#2563EB', pointRadius: 0 });
      }
      chartDrawdown = new Chart(ctx, {
        type: 'line',
        data: { labels: ds.labels, datasets: datasets },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { intersect: false, mode: 'index' },
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: function(c) { return c.dataset.label + '：' + c.parsed.y + '%'; } } }
          },
          scales: {
            x: { grid: { display: false }, ticks: { color: tickCol, maxTicksLimit: 10, font: { size: 11 } } },
            y: { grid: { color: _isDarkTheme() ? 'rgba(248,113,113,0.12)' : 'rgba(200,51,51,0.1)' }, ticks: { color: tickCol, font: { size: 11 }, callback: function(v) { return v + '%'; } }, max: 0 }
          }
        }
      });
    }

    function renderTop3Drawdowns(top3) {
      var el = document.getElementById('top3DrawdownList');
      if (!el) return;
      if (!top3 || !top3.length) {
        el.innerHTML = '<p class="text-xs col-span-full" style="color:var(--tf-text3);">该时段内无明显回撤</p>';
        return;
      }
      el.innerHTML = top3.map(function(d, i) {
        var recStr = d.recovery_date ? d.recovery_date : '<span style="color:var(--tf-neg);font-weight:600;">未恢复</span>';
        var recDays = d.recovery_days != null ? d.recovery_days + ' 天' : '—';
        return '<div class="p-3 rounded-lg priority-high tf-num" style="background:var(--tf-subtle);border:1px solid var(--tf-border);border-left:3.5px solid var(--tf-neg);">'
          + '<div class="flex items-center justify-between"><span class="text-xs font-bold" style="color:var(--tf-neg);">#' + (i + 1) + '  ' + d.drawdown_pct + '%</span><span class="text-[11px]" style="color:var(--tf-text3);">持续 ' + (d.duration_days != null ? d.duration_days + ' 天' : '—') + '</span></div>'
          + '<div class="text-[11px] mt-1" style="color:var(--tf-text2);">' + (d.peak_date || '') + ' → ' + (d.trough_date || '') + '</div>'
          + '<div class="text-[11px]" style="color:var(--tf-text3);">修复：' + recDays + '（' + recStr + '）</div>'
          + '</div>';
      }).join('');
    }

    var DEFAULT_RISK_FREE_PCT_FALLBACK = 3.73;
    function formatRiskFreePctLabel(rfPct) {
      var n = (rfPct != null && rfPct !== '' && !isNaN(Number(rfPct))) ? Number(rfPct) : DEFAULT_RISK_FREE_PCT_FALLBACK;
      return (Math.round(n * 100) / 100).toString();
    }

    function updateMwrrCompare() { /* V2 单一主收益率卡，不再渲染并列 TWR/MWRR 对比条 */ }

    function selectedRiskMetrics(risk, periodKey, rfPct) {
      var base = Object.assign({}, risk || {}, { benchmark_label: 'QQQ 基准' });
      var chart = returnsOverview && returnsOverview.chart && returnsOverview.chart[periodKey];
      var bench = chart && chart.qqq, portfolio = chart && chart.my;
      if (!bench || !portfolio || bench.length !== portfolio.length || !bench.length) return base;
      if (bench.some(function(v) { return v == null; }) || portfolio.some(function(v) { return v <= -100; })) {
        return Object.assign(base, {
          bench_max_drawdown_pct: null, bench_sharpe_ratio: null,
          bench_sortino_ratio: null, beta: null, alpha_pct: null,
        });
      }
      var peak = -Infinity, maxDd = 0, returns = [], portReturns = [];
      bench.forEach(function(v, i) {
        var level = 1 + Number(v) / 100; peak = Math.max(peak, level); maxDd = Math.max(maxDd, 1 - level / peak);
        if (i) {
          returns.push((1 + Number(v) / 100) / (1 + Number(bench[i - 1]) / 100) - 1);
          portReturns.push((1 + Number(portfolio[i]) / 100) / (1 + Number(portfolio[i - 1]) / 100) - 1);
        }
      });
      var n = returns.length, dailyRf = Math.pow(1 + Number(rfPct || 0) / 100, 1 / 252) - 1;
      function mean(a) { return a.reduce(function(s, x) { return s + x; }, 0) / a.length; }
      function std(a, m) { return Math.sqrt(a.reduce(function(s, x) { return s + Math.pow(x - m, 2); }, 0) / Math.max(1, a.length - 1)); }
      var mb = n ? mean(returns) : 0, mp = n ? mean(portReturns) : 0, sb = n > 1 ? std(returns, mb) : 0;
      var downside = returns.filter(function(x) { return x < dailyRf; }).map(function(x) { return x - dailyRf; });
      var downStd = n ? Math.sqrt(downside.reduce(function(a, x) { return a + x * x; }, 0) / n) : 0;
      var cov = n ? returns.reduce(function(s, x, i) { return s + (portReturns[i] - mp) * (x - mb); }, 0) / n : 0;
      var variance = n ? returns.reduce(function(s, x) { return s + Math.pow(x - mb, 2); }, 0) / n : 0;
      var horizonRf = 100 * (Math.pow(1 + dailyRf, n) - 1);
      var beta = variance > 1e-18 ? Math.round(cov / variance * 100) / 100 : null;
      return Object.assign(base, {
        benchmark_label: 'QQQ 基准',
        bench_max_drawdown_pct: Math.round(maxDd * 1000) / 10,
        bench_sharpe_ratio: sb && rfPct != null ? Math.round(Math.sqrt(252) * (mb - dailyRf) / sb * 100) / 100 : null,
        bench_sortino_ratio: downStd && rfPct != null ? Math.round(Math.sqrt(252) * (mb - dailyRf) / downStd * 100) / 100 : null,
        beta: beta,
        alpha_pct: beta == null || rfPct == null ? null : Math.round((portfolio[portfolio.length - 1] - horizonRf - beta * (bench[bench.length - 1] - horizonRf)) * 100) / 100,
      });
    }

    function updateRiskMetricsTexts(risk, rfPct) {
      var era = document.getElementById('accountEra') ? document.getElementById('accountEra').value : 'all';
      var rfName = era === 'gmas' ? 'IRX (13周美债)' : 'DGS1 (1年期美债)';
      var rfLbl = formatRiskFreePctLabel(rfPct);
      var rfBadge = document.getElementById('riskRfBadge');
      if (rfBadge) rfBadge.textContent = '无风险 ' + rfName + ' = ' + (rfPct != null ? rfLbl + '%' : '—');

      var elDD = document.getElementById('riskMaxDrawdown');
      var elDDCompare = document.getElementById('riskDDCompare');
      var elSharpe = document.getElementById('riskSharpe');
      var elSharpeNote = document.getElementById('riskSharpeNote');
      var elSortino = document.getElementById('riskSortino');
      var elSortinoBench = document.getElementById('riskSortinoBench');
      var elAlpha = document.getElementById('riskAlpha');
      var elAlphaNote = document.getElementById('riskAlphaNote');
      var elBeta = document.getElementById('riskBeta');
      var elBetaNote = document.getElementById('riskBetaNote');
      var elCalmar = document.getElementById('riskCalmar');
      var elCalmarNote = document.getElementById('riskCalmarNote');

      if (elDD) elDD.textContent = (risk && risk.max_drawdown_pct != null) ? '−' + Number(risk.max_drawdown_pct).toFixed(2) + '%' : '—';
      if (elDDCompare) elDDCompare.textContent = (risk && risk.bench_max_drawdown_pct != null) ? '同期 QQQ −' + risk.bench_max_drawdown_pct + '%' : '同期 QQQ —';

      if (elSharpe) elSharpe.textContent = (risk && risk.sharpe_ratio != null) ? Number(risk.sharpe_ratio).toFixed(2) : '—';
      if (elSharpeNote) elSharpeNote.textContent = '同期 QQQ ' + ((risk && risk.bench_sharpe_ratio != null) ? risk.bench_sharpe_ratio : '—');

      if (elSortino) elSortino.textContent = (risk && risk.sortino_ratio != null) ? Number(risk.sortino_ratio).toFixed(2) : '—';
      if (elSortinoBench) elSortinoBench.textContent = '同期 QQQ ' + ((risk && risk.bench_sortino_ratio != null) ? risk.bench_sortino_ratio : '—');

      if (elAlpha) {
        if (risk && risk.alpha_pct != null) {
          elAlpha.textContent = formatPct(risk.alpha_pct);
          elAlpha.style.color = risk.alpha_pct >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)';
        } else { elAlpha.textContent = '—'; elAlpha.style.color = 'var(--tf-text1)'; }
      }
      if (elAlphaNote) elAlphaNote.textContent = (risk && risk.alpha_pct != null) ? 'CAPM 相对 QQQ' : '数据不足';

      if (elBeta) elBeta.textContent = (risk && risk.beta != null) ? Number(risk.beta).toFixed(2) : '—';
      if (elBetaNote) {
        if (risk && risk.beta != null) {
          var b = risk.beta;
          elBetaNote.textContent = (b > 1.2 ? '高波动' : b >= 0.8 ? '同步市场' : b >= 0 ? '低波动' : '反向') + ' · 相对 QQQ';
        } else { elBetaNote.textContent = '相对 QQQ 敏感度'; }
      }

      if (elCalmar) elCalmar.textContent = (risk && risk.calmar_ratio != null) ? Number(risk.calmar_ratio).toFixed(2) : '—';
      if (elCalmarNote) elCalmarNote.textContent = '年化几何收益÷最大回撤';
    }

    function updateRiskMetricsCharts(risk) {
      buildDrawdownChart(risk);
      renderTop3Drawdowns(risk && risk.top3_drawdowns);
    }
    function updateRiskMetrics(risk, rfPct) {
      risk = selectedRiskMetrics(risk, periodToRiskKey(currentPeriod), rfPct);
      updateRiskMetricsTexts(risk, rfPct);
      updateRiskMetricsCharts(risk);
    }

    function scheduleReturnsChartWork(fn) {
      if (typeof requestAnimationFrame !== 'undefined') {
        requestAnimationFrame(function() { requestAnimationFrame(fn); });
      } else { setTimeout(fn, 0); }
    }
    function reliableReturns(data) {
      if (data?.status !== 'ready' || data.reason) return false;
      return ['since','1d','1m','3m','1y','1y_roll'].every(function(key) {
        const card = data.cards?.[key];
        const series = data.chart?.[key]?.my;
        const dates = data.chart?.[key]?.dates;
        return Number.isFinite(card?.pct) && (card.mwr_pct == null || Number.isFinite(card.mwr_pct))
          && Array.isArray(series) && series.length >= 2 && series[0] === 0
          && Array.isArray(dates) && dates.length === series.length
          && dates[dates.length - 1] === data.data_as_of
          && dates.every(function(d, i) {
            return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
              && (!i || d > dates[i - 1] || (i === 1 && d === dates[0]));
          })
          && series.every(function(v) { return Number.isFinite(v) && v >= -100; })
          && Math.abs(series[series.length - 1] - card.pct) < 0.005;
      });
    }

    let accountRequest = 0;
    async function loadReturnsContextAux(token) {
      try {
        const [alloc, sig] = await Promise.all([
          apiGet('/api/allocation'),
          apiGet('/api/gmas/signals'),
        ]);
        if (accountRequest !== token) return;
        if (alloc && Array.isArray(alloc.rows)) {
          allocationList = alloc.rows.map(function(row) {
            return Object.assign({}, row, {
              symbol: row.symbol === 'BRK-B' ? 'BRK.B' : row.symbol,
              sourceSymbol: row.symbol,
            });
          });
          allocationTotalValue = alloc.total_value != null ? Number(alloc.total_value) : null;
          allocationDataAsOf = alloc.data_as_of || allocationDataAsOf;
        }
        if (sig && sig.quality) gmSignalsCache = sig;
        if (returnsOverview) {
          updateReturnsCards(returnsOverview.cards || {});
          renderStrategyDriver(returnsOverview.strategy_driver);
        }
      } catch (e) {}
    }

    async function loadReturnsOverview() {
      const token = ++accountRequest;
      var eraEl = document.getElementById('accountEra');
      if (eraEl && !eraEl.dataset.bound) {
        eraEl.dataset.bound = '1';
        eraEl.addEventListener('change', loadReturnsOverview);
      }
      var theoryEl = document.getElementById('accountTheory');
      if (theoryEl && !theoryEl.dataset.bound) {
        theoryEl.dataset.bound = '1';
        theoryEl.addEventListener('change', function() { buildReturnsChart(currentPeriod); });
      }
      const era = eraEl ? eraEl.value : 'all';
      const status = document.getElementById('accountStatus');
      const section = document.getElementById('section-returns');
      section.classList.add('returns-pending');
      ++monthlyRequest;
      if (status) status.textContent = '正在读取…';
      const data = await apiGet('/api/returns-overview' + (era === 'all' ? '' : '?era=' + era));
      if (accountRequest !== token) return;
      if (!reliableReturns(data)) {
        returnsOverview = null;
        window.__monthlyReturnsData = null;
        if (theoryEl) theoryEl.disabled = true;
        if (status) {
          status.textContent = era === 'gmas' && data?.not_started === true && data.boundary
            ? 'GMAS 实盘尚未开始 · 预计分界日 ' + data.boundary + '（当前可切换至「全部账本」查看连续表现）'
            : '数据待核实 · 暂不展示本期收益。';
        }
        return;
      }
      section.classList.remove('returns-pending');
      returnsOverview = data;
      if (status) {
        status.innerHTML = [
          data?.boundary ? '<span class="whitespace-nowrap">分界日 ' + data.boundary + '</span>' : '',
          data?.cards?.since ? '<span class="whitespace-nowrap">' + (data.since_date || '') + ' 至 ' + data.data_as_of + '</span>' : '',
          data?.cards?.since ? '<span class="whitespace-nowrap">无风险 ' + (era === 'gmas' ? 'IRX' : 'DGS1') + '</span>' : '',
          data?.cards?.since ? '<span class="whitespace-nowrap">日末现金流</span>' : '',
          data?.cards?.since ? '<span class="whitespace-nowrap">主对比 QQQ 基准</span>' : '本时期暂无有效数据',
        ].filter(Boolean).join('<span class="mx-1.5 opacity-60">·</span>');
      }
      var hasTheory = Boolean(data?.chart?.since?.theory?.some(function(v) { return v != null; }));
      var theoryLbl = document.getElementById('accountTheoryLabel');
      if (theoryEl) theoryEl.disabled = !hasTheory;
      if (theoryLbl) theoryLbl.classList.toggle('hidden', !hasTheory);

      renderMonthlyHeatmap(null);
      window.__monthlyReturnsData = null;
      loadMonthlyReturns(era);
      loadReturnsContextAux(token);

      var rk = periodToRiskKey(currentPeriod);
      updateReturnsCards(data.cards || {});
      updateRiskMetricsTexts(selectedRiskMetrics(data.risk_metrics ? data.risk_metrics[rk] : null, rk, data.risk_free_rate_pct), data.risk_free_rate_pct);
      var hAsOf = document.getElementById('historyDataAsOf');
      if (hAsOf) hAsOf.textContent = '行情基准日：' + (data.data_as_of || '--');
      updateGlobalStatusBar({ priceFetchedAt: data.price_fetched_at, dataAsOf: data.data_as_of });
      updateAthBadge(data);

      scheduleReturnsChartWork(function() {
        if (accountRequest !== token) return;
        buildReturnsChart(currentPeriod);
        updateRiskMetricsCharts(data.risk_metrics ? data.risk_metrics[rk] : null);
        renderStrategyDriver(data.strategy_driver);
      });
    }

    function isAllTimeHigh(data) {
      var s = data && data.chart && data.chart.since && data.chart.since.my;
      if (!Array.isArray(s) || s.length < 2) return false;
      var last = s[s.length - 1];
      if (last == null || isNaN(last) || last <= 0) return false;
      var maxVal = -Infinity;
      for (var i = 0; i < s.length; i++) {
        var v = s[i];
        if (v != null && !isNaN(v) && v > maxVal) maxVal = v;
      }
      return last + 1e-6 >= maxVal;
    }

    function updateAthBadge(data) {
      var el = document.getElementById('returnsAthBadge');
      if (!el) return;
      if (!isAllTimeHigh(data)) { el.style.display = 'none'; el.innerHTML = ''; return; }
      var sincePct = data && data.cards && data.cards.since && data.cards.since.pct;
      if (sincePct == null || isNaN(sincePct)) { el.style.display = 'none'; el.innerHTML = ''; return; }
      el.innerHTML = '<span class="ath-spark">✦</span><span>HWM · 累计净值创新高 ' + formatPct(sincePct) + '</span>';
      el.style.display = 'inline-flex';
      el.title = '累计收益创当前时期以来新高';
    }

    // ===== 五资产框架分布与归因快捷入口（替代旧版月投/投弹叙事）=====
    var _driverData = null;
    var _driverActiveKey = null;

    function _fmtPnl(v) { if (window.__sensitiveHidden) return '***'; return (v >= 0 ? '+$' : '−$') + Math.abs(v).toFixed(2); }
    function _fmtPct(v) { return (v >= 0 ? '+' : '') + v + '%'; }

    function renderStrategyDriver(sd) {
      _driverData = sd;
      var barsEl = document.getElementById('assetDriverBars');
      var footEl = document.getElementById('legacyDriverFootnote');
      if (!barsEl) return;

      var hide = window.__isCloudMode || window.__sensitiveHidden;
      var bySym = {};
      var totalAmt = 0;
      (allocationList || []).forEach(function(r) {
        var sym = r.symbol === 'BRK-B' ? 'BRK.B' : r.symbol;
        bySym[sym] = r;
        totalAmt += Number(r.amount) || 0;
      });

      barsEl.innerHTML = _GMAS_ASSET_META.map(function(m) {
        var row = bySym[m.sym];
        var pct = row
          ? (totalAmt > 0 ? Number(row.amount || 0) / totalAmt * 100 : Number(row.pct || 0))
          : 0;
        var valStr = '';
        if (row && !hide && row.amount != null && Number.isFinite(Number(row.amount))) {
          valStr = ' <span style="color:var(--tf-text3);font-weight:400;">($' + Number(row.amount).toLocaleString('en-US', { maximumFractionDigits: 0 }) + ')</span>';
        }
        var width = Math.max(0, Math.min(100, pct));
        var emptyTag = pct <= 0.01 ? ' (当前 0 仓位)' : '';
        return '<button type="button" onclick="window.__jumpToAsset && window.__jumpToAsset(\'' + m.sym + '\')" '
          + 'class="w-full text-left p-2.5 rounded-lg transition cursor-pointer" '
          + 'style="background:var(--tf-subtle);border:1px solid var(--tf-border);">'
          + '<div class="flex items-center justify-between text-xs mb-1.5">'
          + '<span class="font-semibold" style="color:var(--tf-text1);"><span class="inline-block w-2 h-2 rounded-full mr-1.5" style="background:' + m.color + ';"></span>' + m.sym + ' · ' + m.name + '<span style="color:var(--tf-text3);font-weight:400;">' + emptyTag + '</span></span>'
          + '<span class="tf-num font-bold" style="color:' + (pct > 0 ? 'var(--tf-text1)' : 'var(--tf-text3)') + ';">' + pct.toFixed(1) + '%' + valStr + '</span>'
          + '</div>'
          + '<div class="h-1.5 rounded-full overflow-hidden" style="background:var(--tf-border);">'
          + '<div class="h-full rounded-full" style="width:' + width.toFixed(1) + '%;background:' + m.color + ';"></div>'
          + '</div></button>';
      }).join('');

      if (footEl) {
        var era = document.getElementById('accountEra') ? document.getElementById('accountEra').value : 'all';
        if (sd && era !== 'gmas') {
          var parts = [];
          if (sd.rebalance_pct) parts.push('再平衡 ' + _fmtPct(sd.rebalance_pct));
          if (sd.dingtou_pct != null) parts.push('定投 ' + _fmtPct(sd.dingtou_pct));
          if (sd.cash_pct != null) parts.push('现金管理 ' + _fmtPct(sd.cash_pct));
          if (sd.toundan_pct) parts.push('历史投弹 ' + _fmtPct(sd.toundan_pct));
          if (sd.other_pct && Math.abs(sd.other_pct) >= 0.01) parts.push('其他 ' + _fmtPct(sd.other_pct));
          footEl.textContent = '全账本类型占比（含历史时期）：' + parts.join(' · ');
          footEl.classList.remove('hidden');
        } else {
          footEl.classList.add('hidden');
        }
      }
    }

    window.__jumpToAsset = function(sym) {
      if (typeof showSection === 'function') showSection('allocation');
      setTimeout(function() {
        if (typeof loadAssetAnalysis === 'function') loadAssetAnalysis(sym, { forceOpen: true });
      }, 120);
    };

    window.__onThemeChanged = function() {
      if (returnsOverview) {
        buildReturnsChart(currentPeriod);
        var rk = periodToRiskKey(currentPeriod);
        updateRiskMetricsCharts(returnsOverview.risk_metrics ? returnsOverview.risk_metrics[rk] : null);
      }
      if (window.__monthlyReturnsData) renderMonthlyHeatmap(window.__monthlyReturnsData);
      if (trades && trades.length) {
        try { renderTradeCalendar(trades.filter(inLedgerEra)); } catch (e) {}
      }
      if (typeof _redrawAllocationTheme === 'function') _redrawAllocationTheme();
    };

    // ========== 收益卡片与周期按钮联动 ==========
    function setPeriod(p) {
      currentPeriod = p;
      document.querySelectorAll('.period-btn').forEach(function (el) {
        var on = el.dataset.period === p;
        el.classList.toggle('active', on);
        el.classList.toggle('is-active', on);
      });
      if (returnsOverview) {
        updateReturnsCards(returnsOverview.cards || {});
        buildReturnsChart(p);
        var rk = periodToRiskKey(p);
        updateRiskMetrics(returnsOverview.risk_metrics ? returnsOverview.risk_metrics[rk] : null, returnsOverview.risk_free_rate_pct);
      }
    }
