// js/main.js — ES module (split sources: js/common.js + js/tabs/*.js)

// --- tab: common ---
// ========== API 基地址 ==========
    const API_BASE = (window.location.protocol === 'file:' || window.location.port === '') ? 'http://localhost:1001' : '';
    function debugLog() {}  // 已移除 debug 面板，保留空函数避免报错

    // ========== 状态 ==========
    let currentPeriod = '1y';
    let chartCompareMode = 'qqq';  // V2 锁定仅对比 QQQ 基准
    let heatmapCompareMode = 'selected';
    let chartReturns = null;
    let chartAllocation = null;
    let chartRiskAllocation = null;
    let chartStrategyDriver = null;
    var _get_settings_cache = null;
    let fundRecords = [];
    let trades = [];
    let fundEditIndex = null;  // 编辑时为存储索引，新增时为 null
    let tradeEditIndex = null;
    let returnsOverview = null; // { cards, chart }
    let allocationList = [];   // 资产配置列表，由 /api/allocation 拉取
    let allocationTotalValue = null;
    let allocationDataAsOf = '';  // 价格基准日
    let chartSignalHistory = null;
    let gmSignalsCache = null;

    function _tfVar(name, fallback) {
      try {
        var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
        return v || fallback;
      } catch (e) { return fallback; }
    }
    function _isDarkTheme() {
      return document.documentElement.getAttribute('data-theme') === 'dark';
    }

    function updateGlobalStatusBar(opts) {
      opts = opts || {};
      var timeEl = document.getElementById('globalStatusTime');
      var verEl = document.getElementById('globalStatusVersion');
      var modeEl = document.getElementById('globalStatusMode');
      var mobTime = document.getElementById('mobileStatusTime');
      var mobMode = document.getElementById('mobileStatusMode');
      var asOf = opts.dataAsOf || '--';
      if (timeEl) {
        timeEl.innerHTML = '<span class="global-status-dot" style="background:#34D399;"></span>行情基准日：' + asOf;
      }
      if (mobTime) {
        mobTime.innerHTML = '<span class="global-status-dot" style="background:#34D399;"></span>基准日 ' + asOf;
      }
      if (verEl) {
        var ver = window.__cloudDataVersion || window.__localDataVersion || opts.version || '--';
        verEl.innerHTML = '<i class="fas fa-database" style="opacity:.8;"></i>数据版本：' + ver;
      }
      if (modeEl) {
        if (window.__acceptanceReadOnly) {
          modeEl.textContent = '只读验收模式';
          if (mobMode) mobMode.textContent = '只读验收';
        } else if (window.__isCloudMode) {
          modeEl.innerHTML = '<i class="fas fa-lock" style="opacity:.85;"></i>云端只读 · 金额脱敏';
          if (mobMode) mobMode.textContent = '云端只读 ($***)';
        } else {
          modeEl.innerHTML = '<i class="fas fa-unlock" style="opacity:.85;"></i>本地全功能模式';
          if (mobMode) mobMode.textContent = '本地全功能';
        }
      }
    }

    function _heatColor(v) {
      if (v === null || v === undefined) return _tfVar('--tf-subtle', '#F1F5F9');
      var dark = _isDarkTheme();
      var max = 10, t = Math.max(-1, Math.min(1, v / max));
      function mix(a, b, f) {
        return 'rgb(' + a.map(function(x, i) { return Math.round(x + (b[i] - x) * f); }).join(',') + ')';
      }
      if (dark) {
        if (t >= 0) return mix([30, 41, 59], [13, 122, 95], Math.min(1, t * 0.85 + 0.15));
        return mix([30, 41, 59], [185, 28, 28], Math.min(1, -t * 0.85 + 0.15));
      }
      if (t >= 0) return mix([236, 253, 245], [167, 243, 208], Math.min(1, t * 0.9));
      return mix([254, 242, 242], [254, 202, 202], Math.min(1, -t * 0.9));
    }

    function renderMonthlyHeatmap(data) {
      var tbl = document.getElementById('monthlyHeatTable');
      if (!tbl) return;
      var portfolioRows = (data && data.rows) ? data.rows : [];
      function rowsFromSeries(name, values, dates) {
        if (!values || !dates || values.length !== dates.length) return [];
        var grouped = {}, previous = 0;
        values.forEach(function(v, i) {
          var d = dates[i] || '';
          if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || v == null) return;
          var key = d.slice(0, 7), factor = (1 + Number(v) / 100) / (1 + previous / 100);
          if (!grouped[key]) grouped[key] = 1;
          grouped[key] *= factor;
          previous = Number(v);
        });
        var byYear = {};
        Object.keys(grouped).forEach(function(key) {
          var year = key.slice(0, 4), month = Number(key.slice(5, 7)) - 1;
          if (!byYear[year]) byYear[year] = [null,null,null,null,null,null,null,null,null,null,null,null];
          byYear[year][month] = (grouped[key] - 1) * 100;
        });
        return Object.keys(byYear).sort().map(function(year) {
          var months = byYear[year], factor = 1;
          months.forEach(function(v) { if (v != null) factor *= 1 + v / 100; });
          return { year: name + ' · ' + year, months: months, ytd: (factor - 1) * 100 };
        });
      }
      var chart = returnsOverview && returnsOverview.chart && returnsOverview.chart.since;
      var rows = portfolioRows.map(function(r) { return Object.assign({}, r, { year: '账户组合 · ' + r.year }); });
      if (chart && Array.isArray(chart.qqq) && chart.qqq.length) {
        rows = rows.concat(rowsFromSeries('QQQ 基准', chart.qqq, chart.dates));
      }
      if (!rows.length) {
        tbl.innerHTML = '<tbody><tr><td class="text-xs p-2" style="color:var(--tf-text3);">暂无数据</td></tr></tbody>';
        return;
      }
      var months = ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'];
      var head = '<thead><tr><th class="heat-year">序列 · 年份</th>';
      months.forEach(function(m) { head += '<th>' + m + '</th>'; });
      head += '<th style="color:var(--tf-brand);">全年</th></tr></thead>';
      var body = '<tbody>';
      rows.forEach(function(row) {
        body += '<tr><td class="heat-year">' + row.year + '</td>';
        (row.months || []).forEach(function(v) {
          if (v === null || v === undefined) {
            body += '<td class="heat-cell" style="background:var(--tf-subtle);color:var(--tf-text3);">·</td>';
          } else {
            var num = Number(v);
            var txtCol = num >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)';
            body += '<td class="heat-cell" style="background:' + _heatColor(num) + ';color:' + txtCol + ';">' + (num > 0 ? '+' : num < 0 ? '−' : '') + Math.abs(num).toFixed(1) + '</td>';
          }
        });
        var ytd = row.ytd;
        if (ytd === null || ytd === undefined) {
          body += '<td class="heat-cell" style="background:var(--tf-subtle);color:var(--tf-text3);border:1px solid var(--tf-border-strong);">·</td>';
        } else {
          var yNum = Number(ytd);
          var yCol = yNum >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)';
          body += '<td class="heat-cell" style="background:' + _heatColor(yNum / 2) + ';color:' + yCol + ';border:1px solid var(--tf-border-strong);">' + (yNum > 0 ? '+' : yNum < 0 ? '−' : '') + Math.abs(yNum).toFixed(1) + '</td>';
        }
        body += '</tr>';
      });
      body += '</tbody>';
      tbl.innerHTML = head + body;
    }

    let monthlyRequest = 0;
    async function loadMonthlyReturns(era='all') {
      const token = ++monthlyRequest;
      var data = await apiGet('/api/monthly-returns?era=' + encodeURIComponent(era));
      if (token !== monthlyRequest) return;
      renderMonthlyHeatmap(data);
      window.__monthlyReturnsData = data;
    }

    function renderTradeCalendar(tradesList) {
      var grid = document.getElementById('tradeCalendarGrid');
      var note = document.getElementById('tradeCalendarModeNote');
      if (!grid) return;
      var byDate = {};
      (tradesList || []).forEach(function(t) {
        var d = (t.date || '').slice(0, 10);
        if (!d) return;
        if (!byDate[d]) byDate[d] = { count: 0, amount: 0 };
        byDate[d].count += 1;
        if (t.price != null && t.shares != null) byDate[d].amount += Number(t.price) * Number(t.shares);
      });
      var useAmount = !window.__isCloudMode && !window.__sensitiveHidden;
      if (note) note.textContent = useAmount ? '色深 = 当日交易金额（本地）' : '色深 = 当日交易笔数（云端/脱敏）';
      var colors = _isDarkTheme()
        ? ['#1E293B', '#4338CA', '#6366F1', '#818CF8', '#9484F2']
        : ['#E2E8F0', '#DDD6FE', '#A697DF', '#6F5BB5', '#3B2E68'];
      var dates = Object.keys(byDate).sort();
      if (!dates.length) { grid.innerHTML = '<span class="text-xs" style="color:var(--benchmark-gray);">暂无交易</span>'; return; }
      var start = new Date(dates[0]);
      var end = new Date(dates[dates.length - 1]);
      // 防御：日期串畸形会得到 Invalid Date，后续 toISOString 抛 RangeError 且 while 可能死循环
      if (isNaN(start.getTime()) || isNaN(end.getTime())) {
        grid.innerHTML = '<span class="text-xs" style="color:var(--benchmark-gray);">交易日期异常，无法渲染日历</span>';
        return;
      }
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
      var html = '';
      var cur = new Date(start);
      var maxVal = 0;
      dates.forEach(function(d) {
        var v = useAmount ? byDate[d].amount : byDate[d].count;
        if (v > maxVal) maxVal = v;
      });
      while (cur <= end || cur.getDay() !== 0) {
        var ds = cur.toISOString().slice(0, 10);
        var info = byDate[ds];
        var lvl = 0;
        if (info && maxVal > 0) {
          var v = useAmount ? info.amount : info.count;
          var ratio = v / maxVal;
          if (ratio > 0.75) lvl = 4;
          else if (ratio > 0.5) lvl = 3;
          else if (ratio > 0.25) lvl = 2;
          else if (ratio > 0) lvl = 1;
        }
        html += '<span class="cal-cell" style="background:' + colors[lvl] + ';" title="' + ds + (info ? (' · ' + info.count + '笔') : '') + '"></span>';
        cur.setDate(cur.getDate() + 1);
        if (cur > end && cur.getDay() === 0) break;
      }
      grid.innerHTML = html;
    }

    function _renderPctileBar(label, pct, reversed, tip) {
      if (pct == null || pct === undefined || isNaN(pct)) {
        return '<div class="pctile-row"><div class="text-sm">' + label + '</div><div class="text-xs" style="color:var(--benchmark-gray);">暂无数据</div><div></div></div>';
      }
      var p = Math.max(0, Math.min(1, Number(pct)));
      var disp = Math.round(p * 100);
      var color = reversed ? (p < 0.35 ? '#2d8a5e' : p > 0.65 ? '#D64545' : '#2d2a3e') : (p > 0.65 ? '#D64545' : p < 0.35 ? '#2d8a5e' : '#2d2a3e');
      var tipHtml = tip ? ' <span class="info-tip"><i class="fas fa-circle-question" style="font-size:11px;"></i><span class="info-tip-text">' + tip + '</span></span>' : '';
      return '<div class="pctile-row"><div class="text-sm">' + label + tipHtml + '</div>'
        + '<div><div class="pctile-track' + (reversed ? ' rev' : '') + '"><div class="pctile-marker" style="left:' + (p * 100) + '%;"></div></div>'
        + '<div class="pctile-scale"><span>0</span><span>50</span><span>100</span></div></div>'
        + '<div class="text-right font-bold" style="color:' + color + ';">' + disp + '</div></div>';
    }

    function renderQuantilePanel(qe) {
      var qpEl = document.getElementById('quantilePanel');
      if (!qpEl || !qe) return;
      qpEl.innerHTML = '<div class="rounded-xl p-4" style="background:#fff;box-shadow:0 2px 12px rgba(74,61,124,0.06);">'
        + _renderPctileBar('VIX 3年分位', qe.vix_3y_pctile, false, '当前 VIX 在近 3 年分布中的百分位')
        + _renderPctileBar('PE 10年分位', qe.pe_10y_pctile, true, '估值越高分位越高')
        + _renderPctileBar('PE 3年分位', qe.pe_3y_pctile, true, '')
        + _renderPctileBar('EMA200 偏离分位', qe.ema200_deviation_3y_pctile, true, '')
        + _renderPctileBar('EMA20 偏离分位', qe.ema20_deviation_3y_pctile, true, '')
        + _renderPctileBar('QQQM 跌幅分位', qe.qqqm_drop_3y_pctile, false, '相对 3 年高点的回撤深度')
        + '<div class="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3 pt-3" style="border-top:1px solid rgba(74,61,124,0.08);">'
        + '<div class="text-center"><div class="text-xs" style="color:var(--benchmark-gray);">QQQM</div><div class="font-bold">' + (qe.qqqm_price ? '$' + qe.qqqm_price : '--') + '</div></div>'
        + '<div class="text-center"><div class="text-xs" style="color:var(--benchmark-gray);">VIX</div><div class="font-bold">' + (qe.vix_price || '--') + '</div></div>'
        + '<div class="text-center"><div class="text-xs" style="color:var(--benchmark-gray);">10Y</div><div class="font-bold">' + (qe.tnx_yield ? qe.tnx_yield + '%' : '--') + '</div></div>'
        + '<div class="text-center"><div class="text-xs" style="color:var(--benchmark-gray);">IAU</div><div class="font-bold">' + (qe.iau_price ? '$' + qe.iau_price : '--') + '</div></div>'
        + '</div></div>';
    }

    function renderSignalHistory(entries) {
      var listEl = document.getElementById('signalTimelineList');
      var ph = document.getElementById('chartSignalHistoryPlaceholder');
      entries = entries || [];
      if (!entries.length) {
        if (listEl) listEl.innerHTML = '<p class="text-sm" style="color:var(--benchmark-gray);">暂无信号历史，将在每日访问/CI 预计算后逐步积累。</p>';
        if (ph) ph.style.display = 'flex';
        return;
      }
      function _money(n) { return n == null ? '' : '$' + Math.round(Number(n)).toLocaleString('en-US'); }
      function _amt(n) { return n != null ? ' (' + _money(n) + ')' : ''; }
      var events = [];
      entries.slice().reverse().forEach(function(e) {
        if (e.bomb_event) {
          events.push({
            date: e.date, type: 'trigger', level: e.bomb_level || '投弹',
            K: (e.bomb_signal_pct != null ? Number(e.bomb_signal_pct) / 100 : null),
            actualBombPct: e.actual_bomb_pct,
            sigAmt: e.bomb_signal_amount, actAmt: e.bomb_actual_amount
          });
        }
        if (e.monthly_event) {
          events.push({
            date: e.date, type: 'monthly', S: e.S, signalM: e.signal_M, actualM: e.actual_M,
            sigAmt: e.signal_amount, actAmt: e.actual_invest
          });
        }
      });
      if (listEl) {
        listEl.innerHTML = events.length ? events.slice(0, 24).map(function(ev) {
          if (ev.type === 'monthly') {
            var sig = (ev.signalM != null ? Number(ev.signalM).toFixed(2) + 'x' : (ev.S != null ? 'S=' + Number(ev.S).toFixed(2) : '—')) + _amt(ev.sigAmt);
            var exec;
            if (ev.actualM != null) {
              var a = Number(ev.actualM), col = 'var(--benchmark-gray)', tag = '持平';
              // 执行差距在 1%（相对倍率）内算持平
              if (ev.signalM != null) { var s = Number(ev.signalM); var tol = Math.abs(s) * 0.01; if (a > s + tol) { col = '#0d9488'; tag = '↑ 超投'; } else if (a < s - tol) { col = '#D64545'; tag = '↓ 欠投'; } }
              exec = '<span class="text-xs" style="color:' + col + ';white-space:nowrap;">实际 ' + a.toFixed(2) + 'x' + _amt(ev.actAmt) + ' · ' + tag + '</span>';
            } else {
              exec = '<span class="text-xs" style="color:var(--benchmark-gray);white-space:nowrap;">实际 —（' + (window.__isCloudMode ? '本地模式可见' : '本月暂无定投') + '）</span>';
            }
            return '<div class="signal-timeline-item"><div class="signal-tl-dot" style="background:#0d9488;"><i class="fas fa-calendar-check"></i></div>'
              + '<div style="flex:1;min-width:0;"><div class="flex justify-between gap-2 items-center">'
              + '<span class="font-medium text-sm" style="color:var(--deep-purple);white-space:nowrap;">月投 · 信号 ' + sig + '</span>'
              + '<span class="flex items-center gap-2" style="margin-left:auto;">' + exec + '<span class="text-xs" style="color:var(--benchmark-gray);">' + ev.date + '</span></span>'
              + '</div></div></div>';
          }
          var sigB = (ev.K != null ? '信号 ' + (Number(ev.K) * 100).toFixed(1) + '%' : '信号 —') + _amt(ev.sigAmt);
          var bombExec;
          if (ev.actualBombPct != null) {
            var ab = Number(ev.actualBombPct), bcol = 'var(--benchmark-gray)', btag = '持平';
            // 执行差距在 1 个百分点内算持平
            if (ev.K != null) { var sk = Number(ev.K) * 100; if (ab > sk + 1) { bcol = '#0d9488'; btag = '↑ 超投'; } else if (ab < sk - 1) { bcol = '#D64545'; btag = '↓ 欠投'; } }
            bombExec = '<span class="text-xs" style="color:' + bcol + ';white-space:nowrap;">实际 ' + ab.toFixed(1) + '%' + _amt(ev.actAmt) + ' · ' + btag + '</span>';
          } else if (ev.actAmt != null) {
            bombExec = '<span class="text-xs" style="color:var(--benchmark-gray);white-space:nowrap;">实际 ' + _money(ev.actAmt) + '（池未入金）</span>';
          } else {
            bombExec = '<span class="text-xs" style="color:var(--benchmark-gray);white-space:nowrap;">实际 —（' + (window.__isCloudMode ? '本地模式可见' : '近邻无执行') + '）</span>';
          }
          return '<div class="signal-timeline-item"><div class="signal-tl-dot" style="background:#D64545;"><i class="fas fa-crosshairs"></i></div>'
            + '<div style="flex:1;min-width:0;"><div class="flex justify-between gap-2 items-center">'
            + '<span class="font-medium text-sm" style="color:var(--deep-purple);white-space:nowrap;">' + (ev.level || '投弹') + ' 投弹 · ' + sigB + '</span>'
            + '<span class="flex items-center gap-2" style="margin-left:auto;">' + bombExec + '<span class="text-xs" style="color:var(--benchmark-gray);">' + ev.date + '</span></span>'
            + '</div></div></div>';
        }).join('') : '<p class="text-sm" style="color:var(--benchmark-gray);">暂无触发事件记录。</p>';
      }
      // 图表（按日期连续轴）：月投信号倍率 M（每月月末，左轴折线）+ 投弹信号 K%（当日，右轴散点）
      function _ts(d) { var p = (d || '').slice(0, 10).split('-'); return p.length === 3 ? Date.UTC(+p[0], +p[1] - 1, +p[2]) : null; }
      var mPts = entries.filter(function(e) { return e.monthly_event && e.signal_M != null && _ts(e.date) != null; })
        .map(function(e) { return { x: _ts(e.date), y: Number(e.signal_M) }; });
      var bPts = entries.filter(function(e) { return e.bomb_signal_pct != null && _ts(e.date) != null; })
        .map(function(e) { return { x: _ts(e.date), y: Number(e.bomb_signal_pct) }; });
      // 时间线 x 轴对齐「月投 M 折线」的首末点，使曲线从左坐标轴连续起始、右端贴边，无两侧空白
      // （月投 M 是主曲线；个别早于首个月末的投弹散点会被裁掉，仍保留在下方数据行）。
      var baseTs = (mPts.length ? mPts : bPts).map(function(p) { return p.x; });
      var xMin = baseTs.length ? Math.min.apply(null, baseTs) : undefined;
      var xMax = baseTs.length ? Math.max.apply(null, baseTs) : undefined;
      var ctx = document.getElementById('chartSignalHistory');
      if (!ctx) return;
      if (chartSignalHistory) chartSignalHistory.destroy();
      if (ph) ph.style.display = 'none';
      function _fmtMonth(ms) { var d = new Date(ms); return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2); }
      function _fmtDay(ms) { var d = new Date(ms); return _fmtMonth(ms) + '-' + ('0' + d.getUTCDate()).slice(-2); }
      chartSignalHistory = new Chart(ctx, {
        data: {
          datasets: [
            { type: 'line', label: '月投信号倍率 M', data: mPts, yAxisID: 'y', borderColor: '#4A3D7C', backgroundColor: 'rgba(74,61,124,0.08)', fill: true, tension: 0.3, pointRadius: 4, pointHoverRadius: 6 },
            { type: 'scatter', label: '投弹信号 K%', data: bPts, yAxisID: 'y1', borderColor: '#D64545', backgroundColor: '#D64545', pointStyle: 'crossRot', pointRadius: 6, pointHoverRadius: 8, borderWidth: 2 }
          ]
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { labels: { font: { size: 11 }, color: '#8A9199', usePointStyle: true } },
            tooltip: { callbacks: {
              title: function() { return ''; },
              label: function(c) {
                return c.dataset.yAxisID === 'y1'
                  ? '投弹信号 K = ' + Number(c.parsed.y).toFixed(1) + '%（' + _fmtDay(c.parsed.x) + '）'
                  : '月投倍率 M = ' + Number(c.parsed.y).toFixed(2) + 'x（' + _fmtMonth(c.parsed.x) + '）';
              }
            } }
          },
          scales: {
            x: { type: 'linear', min: xMin, max: xMax, ticks: { color: '#8A9199', maxTicksLimit: 8, font: { size: 10 }, callback: function(v) { return _fmtMonth(v); } }, grid: { display: false } },
            y: { position: 'left', suggestedMin: 0.25, suggestedMax: 2.0, title: { display: true, text: '月投倍率 M', color: '#8A9199', font: { size: 10 } }, ticks: { color: '#8A9199', font: { size: 10 }, callback: function(v) { return Number(v).toFixed(2) + 'x'; } }, grid: { color: 'rgba(74,61,124,0.06)' } },
            y1: { position: 'right', beginAtZero: true, title: { display: true, text: '投弹信号 K%', color: '#D64545', font: { size: 10 } }, ticks: { color: '#D64545', font: { size: 10 }, callback: function(v) { return Number(v).toFixed(0) + '%'; } }, grid: { display: false } }
          }
        }
      });
    }

    async function loadSignalHistory() {
      var data = await apiGet('/api/signal-history');
      renderSignalHistory(data && data.entries ? data.entries : []);
    }

    if (typeof window.__sensitiveHidden === 'undefined') {
      window.__isCloudMode = window.location.hostname.indexOf('github.io') !== -1;
      window.__sensitiveHidden = window.__isCloudMode;
    }
    if (window.__isCloudMode) document.documentElement.classList.add('cloud-mode');

    // ========== 请求封装（带错误处理）==========
    function _mapApiToStatic(path) {
      var base = './data/computed/';
      var qIdx = path.indexOf('?');
      var route = qIdx >= 0 ? path.substring(0, qIdx) : path;
      var params = qIdx >= 0 ? path.substring(qIdx + 1) : '';
      var query = new URLSearchParams(params);
      var era = query.get('era') || 'all';
      var period = query.get('period') || 'all';
      var name = route.slice(5);
      if (!route.startsWith('/api/') || !['all','v131','gmas'].includes(era)) return null;
      var scoped = ['trade-summary','returns-overview','monthly-returns'].includes(name);
      if (!scoped && era !== 'all') return null;
      var suffix = era === 'all' ? '' : '-' + era;
      if (name === 'trade-summary') {
        return ['all','year','month'].includes(period) ? base + name + '-' + period + suffix + '.json' : null;
      }
      if (['strategy-review','gmas/review','archive/v131/review'].includes(name)) {
        return ['all','1m','3m','1y','1y_roll'].includes(period) ? base + name.replaceAll('/', '-') + '-' + period + '.json' : null;
      }
      if (scoped || ['version','fund-records','trades','allocation','signals','signal-history','stress-test',
          'gmas/signals','gmas/settings','gmas/rebalance','gmas/signal-history','gmas/stress-test',
          'archive/v131/meta','archive/v131/signals','archive/v131/signal-history','archive/v131/reserve'].includes(name)) {
        return base + name.replaceAll('/', '-') + suffix + '.json';
      }
      if (/^asset-analysis\/[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z]{1,3})?$/.test(name)) {
        return base + name.replace('/', '-') + '.json';
      }
      return null;
    }
    // 云端模式数据版本号：由 ensureCloudVersion() 从 version.json.updated_at 读出，
    // 作为所有 data/computed/*.json 的 ?v= 查询串，数据一旦更新 URL 即变化，
    // 手机浏览器/CDN 的旧缓存自然失效；未更新前仍可享受缓存。
    window.__cloudDataVersion = window.__cloudDataVersion || '';
    window.__localDataVersion = window.__localDataVersion || '';
    function _withVersion(url) {
      var v = window.__cloudDataVersion;
      if (!v) return url;
      return url + (url.indexOf('?') >= 0 ? '&' : '?') + 'v=' + encodeURIComponent(v);
    }
    window.__cloudVersionPromise = window.__cloudVersionPromise || null;
    var _CC_VER_KEY = '__TF_cv';   // localStorage key: { v, t }
    var _CC_DAT_PFX = '__TF_cd:';  // localStorage key prefix for data: { v, d }
    var _CC_VER_TTL = 5 * 60 * 1000; // 5 分钟版本缓存有效期
    function _ccGetVer() {
      try { var o = JSON.parse(localStorage.getItem(_CC_VER_KEY) || 'null'); return (o && o.v && typeof o.t === 'number') ? o : null; } catch(e) { return null; }
    }
    function _ccSetVer(v) {
      try { localStorage.setItem(_CC_VER_KEY, JSON.stringify({ v: v, t: Date.now() })); } catch(e) {}
    }
    function _ccGetDat(url) {
      try { return JSON.parse(localStorage.getItem(_CC_DAT_PFX + url) || 'null'); } catch(e) { return null; }
    }
    function _ccSetDat(url, data) {
      if (!window.__cloudDataVersion) return;
      try { localStorage.setItem(_CC_DAT_PFX + url, JSON.stringify({ v: window.__cloudDataVersion, d: data })); } catch(e) {}
    }
    function ensureCloudVersion() {
      if (!window.__isCloudMode) return Promise.resolve();
      if (window.__cloudVersionPromise) return window.__cloudVersionPromise;
      // 先保留最近一次成功版本作为断网兜底，但每次新页面访问仍需探测远端最新版本。
      var cv = _ccGetVer();
      if (!window.__cloudDataVersion && cv) {
        window.__cloudDataVersion = cv.v;
        updateGlobalStatusBar({});
      }
      window.__cloudVersionPromise = (async function() {
        try {
          var u = './data/computed/version.json?t=' + Date.now();
          var res = await fetch(u, { cache: 'no-store' });
          if (res && res.ok) {
            var j = await res.json();
            if (j && j.updated_at) {
              window.__cloudDataVersion = String(j.updated_at);
              _ccSetVer(window.__cloudDataVersion);
              updateGlobalStatusBar({});
              return;
            }
          }
        } catch (e) { /* ignore */ }
        // 网络或版本文件暂不可用时保留最近成功版本，继续读取对应的本地缓存。
        // 首次访问无历史版本时才生成一次性 cache-buster，仍会直接尝试最新静态文件。
        if (!window.__cloudDataVersion) window.__cloudDataVersion = String(Date.now());
      })();
      return window.__cloudVersionPromise;
    }
    async function ensureLocalVersion() {
      if (window.__isCloudMode) return;
      var data = await apiGet('/api/version');
      if (data && data.updated_at) window.__localDataVersion = String(data.updated_at);
    }
    async function apiGet(path) {
      if (window.__isCloudMode) {
        var staticUrl = _mapApiToStatic(path);
        if (!staticUrl) return null;
        await ensureCloudVersion();
        // 版本命中缓存：直接返回，无需网络请求
        var cached = _ccGetDat(staticUrl);
        if (cached && cached.v === window.__cloudDataVersion && cached.d != null) {
          return cached.d;
        }
        const requestedVersion = window.__cloudDataVersion;
        const res = await fetch(_withVersion(staticUrl)).catch(function() { return null; });
        if (!res || !res.ok) return null;
        try {
          var data = await res.json();
          if (requestedVersion !== window.__cloudDataVersion) return null;
          _ccSetDat(staticUrl, data);
          return data;
        } catch(e) { return null; }
      }
      const url = API_BASE + path;
      const res = await fetch(url).catch(function (err) {
        return null;
      });
      if (!res || !res.ok) return null;
      try {
        return await res.json();
      } catch (e) {
        return null;
      }
    }
    async function apiPost(path, body, duplicateAt) {
      if (window.__isCloudMode || window.__acceptanceReadOnly) return { ok: false, status: 403 };
      const url = API_BASE + path;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(duplicateAt==null?{}:{'X-Confirm-Duplicate':String(duplicateAt)}) },
          body: body ? JSON.stringify(body) : undefined
        });
        var data = null;
        try {
          var ct = res.headers.get('content-type') || '';
          if (ct.indexOf('application/json') !== -1) data = await res.json();
        } catch (e1) {}
        if (res.status===409 && duplicateAt==null && Number.isInteger(data?.duplicate_at) &&
            window.confirm(data.error+'。请核对全部明细，确认属于不同流水并继续入账？')) {
          return apiPost(path,body,data.duplicate_at);
        }
        return res.ok ? { ok: true, data: data } : { ok: false, status: res.status, data: data };
      } catch (e) { return { ok: false, status: 0 }; }
    }

    // ========== 工具：按日期降序 ==========
    function sortByDateDesc(arr, dateKey) {
      return [...arr].sort((a, b) => (b[dateKey] || '').localeCompare(a[dateKey] || ''));
    }

// --- tab: returns ---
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

// --- tab: allocation ---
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

// --- tab: history ---
// ========== 交易历史：出入金与交易（V2：交易类别/用途 + 方向筛选 + 批次胶囊 + 筛选小计）==========
    let ledgerBoundary = '', summaryPeriod = 'all', summaryGeneration = 0, ledgerGeneration = 0;
    const ledgerEvents = new Map();
    const ledgerReasons = { initial_transition: '首次切换', gear_change: '换挡', drift: '漂移越界', cash_fill: '入金填坑' };

    function ledgerEra() {
      return document.getElementById('tradeEra')?.value || 'all';
    }
    function inLedgerEra(row) {
      const era = ledgerEra();
      return era === 'all' || !!ledgerBoundary && (era === 'gmas' ? row.date >= ledgerBoundary : row.date < ledgerBoundary);
    }
    function batchNote(row) {
      if (window.__isCloudMode || !(row.batch_id || row.signal_month || row.rebalance_reason)) return '';
      const event = ledgerEvents.get(row.batch_id);
      const status = { partial: '部分成交', completed: '已完成', skipped: '跳过', deferred: '延期', exception: '异常' };
      const matched = event && (!row.signal_month || event.month === row.signal_month);
      return '<div class="text-[11px] mt-1 px-1.5 py-0.5 rounded inline-block" style="background:var(--tf-subtle);border:1px solid var(--tf-border);color:var(--tf-text2);overflow-wrap:anywhere;max-width:19rem">'
        + '批次 ' + gmText(_m(row.batch_id || '未关联'))
        + ' · 月末 ' + gmText(row.signal_month || event?.month)
        + ' · ' + gmText(ledgerReasons[row.rebalance_reason] || '原因未知')
        + ' · 状态 ' + (matched && status[event.state] || '未知') + '</div>';
    }

    function syncEraCategoryVisibility() {
      const era = ledgerEra();
      document.querySelectorAll('.trade-type-filter-btn[data-type]').forEach(function(btn) {
        const tp = btn.dataset.type;
        const hideV1 = era === 'gmas' && (tp === '投弹' || tp === '投机');
        btn.classList.toggle('hidden', hideV1);
      });
    }

    document.addEventListener('change', function(e) {
      if (e.target.id === 'tradeEra') {
        syncEraCategoryVisibility();
        renderFundTable();
        renderTradesTable();
        renderTradeCalendar(trades.filter(inLedgerEra));
        loadTradeSummary();
        return;
      }
      if (e.target.id === 'tradeFilterSide') {
        renderTradesTable();
      }
    });

    let fundFailed = false, tradesFailed = false;
    function renderFundTable() {
      const tbody = document.getElementById('fundTableBody');
      if (!tbody) return;
      if (fundFailed) {
        tbody.innerHTML = '<tr><td colspan="4" class="p-4 text-center">数据待核实</td></tr>';
        return;
      }
      const withIndex = fundRecords.map(function (r, i) { return Object.assign({}, r, { _i: i }); });
      const sorted = sortByDateDesc(withIndex.filter(inLedgerEra), 'date');
      const inflowSub = document.getElementById('sumInflowSub');
      if (inflowSub && !window.__isCloudMode) {
        const depCnt = sorted.filter(function(r) { return Number(r.amount) > 0; }).length;
        inflowSub.textContent = '共 ' + depCnt + ' 笔外部转入';
      }
      if (!sorted.length) {
        tbody.innerHTML = '<tr><td colspan="4" class="p-4 text-center" style="color:var(--tf-text3);">暂无出入金记录</td></tr>';
        return;
      }
      var hide = window.__sensitiveHidden;
      var cloud = window.__isCloudMode || window.__acceptanceReadOnly;
      tbody.innerHTML = sorted.map(function (r) {
        const amt = Number(r.amount);
        var amtStr = hide ? '***' : ((amt >= 0 ? '+$' : '−$') + Math.abs(amt).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        var amtCol = amt >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)';
        var ops = cloud ? '' : '<td class="p-3 cloud-hide-col"><div class="flex justify-end items-center gap-2 whitespace-nowrap"><button type="button" class="btn-fund-edit text-xs font-medium hover:underline" style="color:var(--tf-brand);" data-index="' + r._i + '">编辑</button><button type="button" class="btn-fund-delete text-xs font-medium hover:underline" style="color:var(--tf-neg);" data-index="' + r._i + '">删除</button></div></td>';
        return '<tr data-index="' + r._i + '"><td class="p-3 whitespace-nowrap">' + r.date + '</td><td class="p-3 text-right font-semibold" style="color:' + (hide ? 'var(--tf-text1)' : amtCol) + ';">' + amtStr + '</td><td class="p-3" style="color:var(--tf-text2);">' + gmText(hide ? '***' : r.note || '-') + '</td>' + ops + '</tr>';
      }).join('');
    }

    var _typeTagStyle = {
      '再平衡': 'background:var(--tf-brand-soft);color:var(--tf-brand);border:1px solid rgba(59,46,104,0.18);',
      '定投': 'background:rgba(13,122,95,0.10);color:var(--tf-pos);border:1px solid rgba(13,122,95,0.22);',
      '投弹': 'background:var(--tf-subtle);color:var(--tf-text3);border:1px solid var(--tf-border);',
      '投机': 'background:var(--tf-subtle);color:var(--tf-text3);border:1px solid var(--tf-border);',
      '现金管理': 'background:rgba(2,132,199,0.10);color:#0284C7;border:1px solid rgba(2,132,199,0.24);',
      '分红': 'background:rgba(13,122,95,0.10);color:var(--tf-pos);border:1px solid rgba(13,122,95,0.22);',
      '合股拆股': 'background:var(--tf-warn-bg);color:var(--tf-warn);border:1px solid rgba(180,83,9,0.24);',
    };
    function _typeTag(t) {
      var s = _typeTagStyle[t] || 'background:var(--tf-subtle);color:var(--tf-text2);';
      var label = t === '投弹' ? '历史投弹 (v1)' : (t || '--');
      return '<span class="px-2 py-0.5 rounded text-[11px] font-semibold whitespace-nowrap" style="' + s + '">' + label + '</span>';
    }
    var TRADE_TYPE_FILTER_OPTIONS = ['再平衡', '定投', '现金管理', '分红', '合股拆股', '投弹', '投机'];
    var TRADE_TYPE_FILTER_DEFAULT = ['再平衡', '定投', '现金管理', '分红', '合股拆股', '投弹', '投机'];

    function _setTradeTypeFilterBtnStyle(btn, active) {
      if (!btn) return;
      btn.classList.toggle('is-active', Boolean(active));
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    function syncTradeTypeAllBtn() {
      var allBtn = document.querySelector('.trade-type-filter-btn[data-type="__all__"]');
      var typeBtns = document.querySelectorAll('.trade-type-filter-btn[data-type]:not([data-type="__all__"]):not(.hidden)');
      var allActive = typeBtns.length > 0;
      typeBtns.forEach(function (b) {
        if (b.getAttribute('aria-pressed') !== 'true') allActive = false;
      });
      _setTradeTypeFilterBtnStyle(allBtn, allActive);
    }
    function setTradeTypeFilters(types) {
      var set = {};
      (types || []).forEach(function (t) { set[t] = true; });
      document.querySelectorAll('.trade-type-filter-btn[data-type]:not([data-type="__all__"])').forEach(function (b) {
        _setTradeTypeFilterBtnStyle(b, !!set[b.dataset.type]);
      });
      syncTradeTypeAllBtn();
    }
    function getSelectedTradeTypes() {
      var selected = [];
      document.querySelectorAll('.trade-type-filter-btn[data-type]:not([data-type="__all__"]):not(.hidden)').forEach(function (b) {
        if (b.getAttribute('aria-pressed') === 'true') selected.push(b.dataset.type);
      });
      return selected;
    }
    function initTradeTypeFilters() {
      syncEraCategoryVisibility();
      setTradeTypeFilters(TRADE_TYPE_FILTER_DEFAULT);
    }
    function refreshTradeSymbolOptions() {
      var sel = document.getElementById('tradeFilterSymbol');
      if (!sel) return;
      var prev = sel.value || '__all__';
      var set = {};
      (trades || []).forEach(function (r) { if (r && r.symbol) set[r.symbol] = true; });
      var symbols = Object.keys(set).sort();
      var html = '<option value="__all__">标的：全部</option>';
      symbols.forEach(function (s) {
        html += '<option value="' + s + '">' + s + '</option>';
      });
      sel.innerHTML = html;
      sel.value = (prev === '__all__' || symbols.indexOf(prev) >= 0) ? prev : '__all__';
    }

    function renderTradesTable() {
      const tbody = document.getElementById('tradesTableBody');
      if (!tbody) return;
      if (tradesFailed) {
        tbody.innerHTML = '<tr><td colspan="9" class="p-4 text-center">数据待核实</td></tr>';
        return;
      }
      const withIndex = trades.map(function (r, i) { return Object.assign({}, r, { _i: i }); });
      var symSel = document.getElementById('tradeFilterSymbol');
      var symFilter = symSel ? symSel.value : '__all__';
      var sideSel = document.getElementById('tradeFilterSide');
      var sideFilter = sideSel ? sideSel.value : '__all__';
      var typeFilters = getSelectedTradeTypes();
      var filtered = withIndex.filter(function (r) {
        if (!inLedgerEra(r)) return false;
        if (symFilter !== '__all__' && r.symbol !== symFilter) return false;
        if (sideFilter !== '__all__' && r.action !== sideFilter) return false;
        if (!typeFilters.length) return false;
        if (typeFilters.indexOf(r.type || '') < 0) return false;
        return true;
      });
      const sorted = sortByDateDesc(filtered, 'date');
      var hide = window.__sensitiveHidden;
      var cloud = window.__isCloudMode || window.__acceptanceReadOnly;

      var subEl = document.getElementById('tradesSubtotalText');
      if (subEl) {
        if (cloud || hide) {
          subEl.textContent = '当前筛选小计：' + sorted.length + ' 笔展示 · 金额已脱敏';
        } else {
          var commSum = sorted.reduce(function(s, r) { return s + Number(r.commission || 0); }, 0);
          subEl.textContent = '当前筛选小计：' + sorted.length + ' 笔展示 · 佣金合计 $' + commSum.toFixed(2);
        }
      }

      if (!sorted.length) {
        var emptyText = trades.length === 0 ? '暂无交易明细' : '当前筛选下无交易明细';
        var colSpan = cloud ? 5 : 9;
        tbody.innerHTML = '<tr><td colspan="' + colSpan + '" class="p-5 text-center" style="color:var(--tf-text3);">' + emptyText + '</td></tr>';
        return;
      }
      tbody.innerHTML = sorted.map(function (r) {
        var autoBadge = r.auto ? ' <span class="text-[11px] px-1.5 py-0.5 rounded font-medium" style="background:var(--tf-subtle);color:var(--tf-brand);border:1px solid var(--tf-border);">自动</span>' : '';
        var editBtn = (cloud || r.auto) ? '' : '<button type="button" class="btn-trade-edit text-xs font-medium hover:underline" style="color:var(--tf-brand);" data-index="' + r._i + '">编辑</button>';
        var delBtn = cloud ? '' : '<button type="button" class="btn-trade-delete text-xs font-medium hover:underline" style="color:var(--tf-neg);" data-index="' + r._i + '">删除</button>';
        var ops = cloud ? '' : '<td class="p-3 cloud-hide-col"><div class="flex justify-end items-center gap-2 whitespace-nowrap">' + editBtn + delBtn + '</div></td>';
        var priceStr = r.price != null ? '$' + Number(r.price).toFixed(2) : '--';
        var sharesStr = hide ? '***' : (r.shares != null ? r.shares : '--');
        var commStr = hide ? '***' : ('$' + Number(r.commission || 0).toFixed(2));
        var totalAmt = (r.price != null && r.shares != null) ? r.price * r.shares : null;
        var totalStr = hide ? '***' : (totalAmt != null ? '$' + totalAmt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '--');
        var actionCol = r.action === '卖出' ? 'var(--tf-neg)' : 'var(--tf-pos)';
        return '<tr data-index="' + r._i + '"><td class="p-3 whitespace-nowrap">' + r.date + '</td><td class="p-3 font-bold">' + r.symbol + '</td><td class="p-3 font-semibold" style="color:' + actionCol + ';">' + r.action + '</td><td class="p-3 text-right">' + priceStr + '</td><td class="p-3 text-right cloud-hide-col">' + sharesStr + '</td><td class="p-3 text-right col-commission cloud-hide-col">' + commStr + '</td><td class="p-3 text-right font-semibold cloud-hide-col">' + totalStr + '</td><td class="p-3 col-type">' + _typeTag(r.type) + autoBadge + batchNote(r) + '</td>' + ops + '</tr>';
      }).join('');
    }

    async function loadTradeSummary(period) {
      const ticket = ++summaryGeneration;
      if (period) summaryPeriod = period;
      document.querySelectorAll('.sum-period-btn').forEach(btn => {
        const active = btn.dataset.period === summaryPeriod;
        btn.classList.toggle('is-active', active);
        btn.style.background = '';
        btn.style.color = '';
      });
      const money = { sumInflow: 'total_inflow', sumOutflow: 'total_outflow', sumCommission: 'total_commission' };
      for (const id of [...Object.keys(money), 'sumCashUtil', 'tradeCount']) {
        const el = document.getElementById(id);
        if (el) el.textContent = '—';
      }
      const data = await apiGet('/api/trade-summary?period=' + summaryPeriod + '&era=' + ledgerEra());
      if (ticket !== summaryGeneration) return;
      const cntEl = document.getElementById('tradeCount');
      if (cntEl) cntEl.textContent = data?.trade_count == null ? '暂无有效汇总' : '成交 ' + data.trade_count + ' 笔';
      for (const [id, key] of Object.entries(money)) {
        const el = document.getElementById(id);
        if (el) el.textContent = window.__isCloudMode ? '***' : data?.[key] == null ? '—' : _usd(data[key]);
      }
      const utilEl = document.getElementById('sumCashUtil');
      if (utilEl && data?.cash_utilization_pct != null) utilEl.textContent = data.cash_utilization_pct + '%';
    }

    let fundRequest = 0;
    async function loadFundRecords() {
      const ticket = ++fundRequest;
      const data = await apiGet('/api/fund-records');
      if (ticket !== fundRequest) return;
      fundFailed = !Array.isArray(data);
      fundRecords = Array.isArray(data) ? data : [];
      renderFundTable();
    }
    async function loadTrades() {
      const ticket = ++ledgerGeneration;
      const [data, settings, book] = await Promise.all([
        apiGet('/api/trades'), apiGet('/api/gmas/settings'),
        window.__isCloudMode ? null : apiGet('/api/gmas/signal-history')
      ]);
      if (ticket !== ledgerGeneration) return;
      ledgerBoundary = settings?.v2_start_date || '';
      ledgerEvents.clear();
      for (const entry of book?.entries || []) {
        for (const event of entry.events || []) ledgerEvents.set(event.batch_id, { month: entry.signal_month, state: event.status });
      }
      renderFundTable();
      tradesFailed = !Array.isArray(data);
      trades = Array.isArray(data) ? data : [];
      _analysisTradesCache = trades;
      refreshTradeSymbolOptions();
      renderTradesTable();
      try { renderTradeCalendar(trades.filter(inLedgerEra)); }
      catch (e) { console.error('renderTradeCalendar 失败（已隔离）:', e); }
    }

    // ========== 主导航切换（支持 hash 路由同步；_skipHash=true 用于 __applyRoute 内部调用）==========
    function showSection(sectionId, _skipHash) {
      document.querySelectorAll('.section-content').forEach(el => el.classList.add('hidden'));
      document.querySelectorAll('.nav-btn').forEach(el => el.classList.remove('is-active'));
      const section = document.getElementById('section-' + sectionId);
      const btn = document.querySelector('.nav-btn[data-section="' + sectionId + '"]');
      if (section) section.classList.remove('hidden');
      if (btn) btn.classList.add('is-active');
      document.querySelectorAll('.mob-tab').forEach(el => el.classList.remove('mob-active'));
      const mobBtn = document.querySelector('.mob-tab[data-section="' + sectionId + '"]');
      if (mobBtn) mobBtn.classList.add('mob-active');
      window.scrollTo(0, 0);
      if (!_skipHash && window.__updateRouteHash) {
        if (sectionId === 'history' && window.__isCloudMode) window.__updateRouteHash(sectionId, 'trades');
        else window.__updateRouteHash(sectionId);
      }
      if (sectionId === 'history') {
        var hr = window.__parseHash ? window.__parseHash(window.location.hash) : null;
        var hsub = (hr && hr.sub) || 'trades';
        if (window.__isCloudMode && hsub === 'fund') hsub = 'trades';
        showHistoryTab(hsub, true);
      }
      if (sectionId === 'returns') loadReturnsOverview();
      if (sectionId === 'allocation') loadAllocation();
      if (sectionId === 'history') {
        if (!window.__isCloudMode) loadFundRecords();
        loadTrades();
        loadTradeSummary('all');
      }
      if (sectionId === 'signals') {
        __lazyLoaded.signals = true;
        loadSignals();
      }
      if (sectionId === 'review' && gmReviewMode === 'stress') loadStressTest();
      if (sectionId === 'review') {
        __lazyLoaded.review = true;
        var activeRevBtn = document.querySelector('.review-period-btn.review-period-active');
        loadStrategyReview(activeRevBtn ? activeRevBtn.dataset.rp : 'all');
      }
    }

    function showHistoryTab(tab, _skipHash) {
      if (window.__isCloudMode && tab === 'fund') tab = 'trades';
      document.querySelectorAll('.history-tab').forEach(el => {
        el.classList.remove('tab-active');
        el.style.color = 'var(--tf-text3)';
      });
      const active = document.querySelector('.history-tab[data-tab="' + tab + '"]');
      if (active) { active.classList.add('tab-active'); active.style.color = 'var(--tf-brand)'; }
      document.getElementById('panel-fund').classList.toggle('hidden', tab !== 'fund');
      document.getElementById('panel-trades').classList.toggle('hidden', tab !== 'trades');
      const readOnly = window.__isCloudMode || window.__acceptanceReadOnly;
      const bAddF = document.getElementById('btnAddFund');
      if (bAddF && !readOnly) bAddF.classList.toggle('hidden', tab !== 'fund');
      ['btnAddTrade', 'btnSmartPaste', 'btnSyncCorpActions'].forEach(function(id) {
        const el = document.getElementById(id);
        if (el && !readOnly) el.classList.toggle('hidden', tab !== 'trades');
      });
      if (!_skipHash && window.__updateRouteHash) window.__updateRouteHash('history', tab);
    }

    function openModal(id) {
      const modal = document.getElementById(id);
      if (modal) { modal.classList.remove('hidden'); modal.classList.add('flex'); modal.setAttribute('aria-hidden', 'false'); }
    }
    function closeModal(id) {
      const modal = document.getElementById(id);
      if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); modal.setAttribute('aria-hidden', 'true'); }
    }

// --- tab: signals ---
// ========== GMAS 决策中心渲染（V2 冷石板 · 对齐 STRATEGY_SPEC V1.4）==========
    function _$(id) { return document.getElementById(id); }
    function _usd(v) { if (window.__sensitiveHidden) return '***'; return v != null ? '$' + Number(v).toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2}) : '--'; }
    function _m(v) { return window.__sensitiveHidden ? '***' : v; }
    function _pct(v) { return v != null ? (v >= 0 ? '+' : '−') + Math.abs(Number(v)).toFixed(2) + '%' : '--'; }
    function _pctColor(v) { return v != null && v < 0 ? 'color:var(--tf-neg);' : v != null && v > 0 ? 'color:var(--tf-pos);' : ''; }

const gmLabels={
  G1_safe:'杠杆安全条件满足',G2_regular:'常规配置',G2_rate:'利率冲击',G3_bear:'防御配置',G4_all_bear:'全熊防御',G4_acute:'急性危机',
  pending:'待执行',partial:'部分完成',completed:'已执行',exception:'异常',skipped:'已跳过',deferred:'已顺延',
  ready:'行情完整',provisional:'盘中暂估',stale:'行情过期',invalid:'数据异常',unavailable:'数据不可用',
  hold:'死区内保持',exit:'清零非目标仓位',drift:'漂移触发',gear_change:'换挡必调',initial_transition:'首次建仓',cash_fill:'增量补缺',
  negative_balance:'数据待核实 · 现金或持仓异常',blocked:'暂停执行',not_ready:'数据未就绪',outside_window:'非执行日',closed:'批次已关闭',window_missed:'已收盘，需复核',
  unreconciled:'待核对可用资金',pending_orders:'有未清挂单',before_start:'尚未到分界日',revision_required:'需复核行情修订',
  fractional_exit:'存在零股待处理',no_affordable_trade:'资金不足一个交易单位',none:'无新增资金',posted:'已入账资金'
};
function gmLabel(key){return gmText(gmLabels[key]??key);}

function gmWaterfall(s) {
  const f = s.flags || {}, mon = s.monitor || {}, gear = mon.gear, scen = mon.scenario;
  const hit = {
    g4: scen === 'G4_acute' || scen === 'G4_all_bear',
    g3: scen === 'G3_bear',
    g1: scen === 'G1_safe',
    g2r: scen === 'G2_rate',
    g2: scen === 'G2_regular',
  };
  const steps = [
    ['1. G4 急性危机 ' + (f.acute ? '(触发)' : f.acute_relief ? '(Washout解除)' : '(未触发)'), hit.g4],
    ['2. G3 确认熊市 ' + (f.bear ? (f.bear_mid ? '(Mid成立解除)' : f.bear_washout ? '(Washout解除)' : '(触发)') : '(未触发)'), hit.g3],
    ['3. G1 杠杆安全 ' + (f.safe ? '(满足)' : '(未满足)'), hit.g1],
    ['4. G2 利率冲击 ' + (mon.macro?.shock ? '(触发)' : '(未触发)'), hit.g2r],
    ['5. G2 常规配置' + (hit.g2 ? ' (命中 ' + gear + ')' : ''), hit.g2],
  ];
  return '<div class="tf-card p-3 mb-3.5 flex flex-wrap items-center gap-2 text-xs">'
    + '<span class="font-bold mr-1" style="color:var(--tf-text2);">四档优先级判定瀑布：</span>'
    + steps.map(([txt, on]) =>
      '<span class="px-2.5 py-1 rounded font-semibold tf-num" style="'
      + (on ? 'background:var(--tf-brand);color:var(--tf-brand-fg);' : 'background:var(--tf-subtle);color:var(--tf-text3);')
      + '">' + (on ? '▶ ' : '') + gmText(txt) + '</span>'
    ).join('')
    + '</div>';
}

function gmDimensions(s){
  const m = s.monitor?.macro || {}, f = s.flags || {}, x = s.indicators || {};
  const fmt = (v, d=4) => Number.isFinite(v) ? v.toFixed(d) : '—';
  const tone = v => v >= 0.99 ? ['var(--tf-pos)', 'var(--tf-pos-bg)'] : v > 0.01 ? ['var(--tf-warn)', 'var(--tf-warn-bg)'] : ['var(--tf-neg)', 'var(--tf-neg-bg)'];
  const [vCol, vBg] = tone(Number(m.vol || 0));
  const [cCol, cBg] = tone(Number(m.credit || 0));
  const [rCol, rBg] = tone(Number(m.rate || 0));
  const [bCol, bBg] = tone(Number(m.breadth || 0));
  const tOk = Boolean(f.long || f.mid);
  const [tCol, tBg] = tOk ? ['var(--tf-pos)', 'var(--tf-pos-bg)'] : ['var(--tf-neg)', 'var(--tf-neg-bg)'];

  const okDot = (ok) => ok ? '<span style="color:var(--tf-pos);font-weight:700;">✓</span>' : '<span style="color:var(--tf-neg);font-weight:700;">✗</span>';
  const dims = [
    ['门禁 · 趋势与双锚', f.long == null ? '—' : f.long ? (f.mid ? 'Long & Mid 成立' : '长期成立') : f.mid ? '中期成立' : '未成立', tCol, tBg,
      'QQQ ' + fmt(x.q, 2) + ' · MA200 ' + fmt(x.q200, 2),
      'BRK锚 ' + okDot(f.brk) + ' · IAU锚 ' + okDot(f.gold),
      null,
      'q q200 q50 ts c20 b bex g gex',
      '长期 Q > 0.985 × Q200。中期 Q > Q50、TS5 < 0.98 且 R(20,C) > −0.5%；BRK/IAU 双锚决定防守槽位或转入 BOXX。'],
    ['波动 P_vol (30%)', Number.isFinite(m.vol) ? m.vol.toFixed(2) + ' (+' + (0.3 * m.vol).toFixed(2) + ')' : '—', vCol, vBg,
      'TS5 = ' + fmt(x.ts, 3) + ' · V15 = ' + fmt(x.v15, 2),
      'RV20 = ' + (Number.isFinite(x.rv) ? (x.rv * 100).toFixed(1) + '%' : '—') + (m.healing ? ' · 修复' + okDot(true) : ''),
      Math.max(8, Math.min(100, Number(m.vol || 0) * 100)),
      'ts v15 v10 rv vxn vix',
      'TS5 < 0.99 且 (V15 < 25 或满足修复条件：TS5 < 0.94、R(10,VXN) < −5%、V15 ≤ 31) 得 1；否则 TS5 < 1.03 且 V15 < 32 得 0.5。'],
    ['信用 P_cred (30%)', Number.isFinite(m.credit) ? m.credit.toFixed(2) + ' (+' + (0.3 * m.credit).toFixed(2) + ')' : '—', cCol, cBg,
      'HYG/IEF = ' + fmt(x.c, 4) + ' · MA100 ' + fmt(x.c100, 4),
      'R(63,C) = ' + (Number.isFinite(x.c63) ? (x.c63 * 100).toFixed(2) + '%' : '—'),
      Math.max(8, Math.min(100, Number(m.credit || 0) * 100)),
      'c c100 c63 c20',
      '0.6 × I(C > C100) + 0.4 × I(R(63,C) > −1%)。'],
    ['利率 P_rate (20%)', Number.isFinite(m.rate) ? m.rate.toFixed(2) + ' (+' + (0.2 * m.rate).toFixed(2) + ')' : '—', rCol, rBg,
      'MOVE = ' + fmt(x.move, 2),
      '63日TNX变动 D = ' + (Number.isFinite(x.d) ? (x.d >= 0 ? '+' : '') + x.d.toFixed(2) : '—'),
      Math.max(8, Math.min(100, Number(m.rate || 0) * 100)),
      'd move rf',
      'Rate_Shock (D > 0.50 且 MOVE > 105) 得 0.2；否则 D > 0.35 或 MOVE > 118 得 0.6；其余 1.0。'],
    ['广度 P_brd (20%)', Number.isFinite(m.breadth) ? m.breadth.toFixed(2) + ' (+' + (0.2 * m.breadth).toFixed(2) + ')' : '—', bCol, bBg,
      'RSP/SPY ' + okDot(Number.isFinite(x.RSP) && x.RSP > 0) + ' · XLY/XLP ' + okDot(Number.isFinite(x.XLY) && x.XLY > 0),
      'SMH/QQQ ' + okDot(Number.isFinite(x.SMH) && x.SMH > 0),
      Math.max(8, Math.min(100, Number(m.breadth || 0) * 100)),
      'XLY SMH RSP',
      '三组相对强弱比严格高于各自 SMA100 依次计 0.40 (XLY/XLP)、0.35 (SMH/QQQ)、0.25 (RSP/SPY)。'],
  ];

  return '<div class="mb-3.5">'
    + '<div class="flex flex-wrap items-center justify-between gap-2 mb-2">'
    + '<h3 class="text-sm font-bold" style="color:var(--tf-text1);">五维计算：趋势双锚门禁 + 四项加权宏观子分（点击卡片展开原始指标与公式）</h3>'
    + '<span class="text-xs tf-num" style="color:var(--tf-text3);">宏观综合分 = ' + gmText(m.score != null ? Number(m.score).toFixed(2) : '—') + ' / 1.00</span>'
    + '</div>'
    + '<div class="dims">' + dims.map(([title, badge, col, bg, line1, line2, pct, keys, rule]) =>
      '<details>'
      + '<summary>'
      + '<div class="text-xs font-bold mb-1.5" style="color:var(--tf-text1);">' + title + '</div>'
      + '<span class="tf-num text-[11px] px-2 py-0.5 rounded-full font-semibold inline-block mb-2" style="background:' + bg + ';color:' + col + ';">' + gmText(badge) + '</span>'
      + '<div class="tf-num text-xs font-semibold mb-0.5" style="color:var(--tf-text1);">' + line1 + '</div>'
      + '<div class="text-[11px] mb-2" style="color:var(--tf-text2);">' + line2 + '</div>'
      + (pct != null ? '<div class="h-1.5 rounded-full overflow-hidden" style="background:var(--tf-subtle);"><div class="h-full rounded-full" style="width:' + pct + '%;background:' + col + ';"></div></div>' : '')
      + '</summary>'
      + '<div class="mt-2 pt-2 border-t text-[11px] tf-num" style="border-color:var(--tf-border);color:var(--tf-text3);">'
      + keys.split(' ').map(k => k.toUpperCase() + ' ' + (x[k]?.toFixed(5) ?? '—')).join('<br>')
      + '<p class="mt-1.5 leading-relaxed">' + rule + '</p></div></details>'
    ).join('') + '</div></div>';
}

function gmOrders(plan){
  if(!plan.simulation && !plan.execution_allowed) return '';
  const leg=(name,rows,isSell)=>'<div class="mb-2"><div class="text-xs font-bold mb-1" style="color:'+(isSell?'var(--tf-neg)':'var(--tf-pos)')+';">'+name+'</div>'
    + (rows.map(r => {
      const orderStr = (isSell ? 'SELL ' : 'BUY ') + r.symbol + ' ' + r.quantity + ' @ $' + Number(r.price).toFixed(2);
      return '<div class="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg mb-1 tf-num text-xs" style="border:1px solid var(--tf-border);background:var(--tf-card);">'
        + '<div><span class="font-bold mr-2">' + gmText(r.symbol) + '</span>'
        + '<span>' + gmText(_m(r.quantity)) + ' 股 × $' + Number(r.price).toFixed(2) + '</span></div>'
        + '<div class="flex items-center gap-2"><span class="font-semibold">' + _usd(r.amount) + '</span>'
        + '<button type="button" class="btn-copy-order tf-btn-outline px-2 py-0.5 text-[11px]" data-order="' + gmText(orderStr) + '">复制指令</button></div></div>';
    }).join('') || '<div class="text-xs" style="color:var(--tf-text3);">无</div>') + '</div>';
  return '<div class="mt-3 pt-3 border-t" style="border-color:var(--tf-border);">'
    + leg('01 卖出', plan.sell_orders, true)
    + leg('02 买入', plan.buy_orders, false)
    + (plan.sell_orders.length ? '<p class="note mb-2">卖出成交入账后重新核对资金，再计算买入。</p>' : '')
    + '<div class="note-pos tf-num"><span class="font-bold">03 资金复核：</span>预算 ' + _usd(plan.budget) + ' · 费用 ' + _usd(plan.fees) + ' · 剩余 ' + _usd(plan.cash_after) + ' · 残余漂移 ' + gmPercent(plan.residual_drift) + '</div></div>';
}

function gmLocal(cfg,p){
  if(window.__isCloudMode) return '<div class="note-subtle text-xs">🔒 GitHub Pages 云端只读 · 不可执行（具体调仓股数、资金核对与沙盒推演仅在本地全功能服务开放）</div>';
  if(window.__acceptanceReadOnly) return '<div class="note text-xs">只读验收模式 · 不可执行</div>';
  const refs=cfg.fund_refs||[];
  return `<div class="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-3.5">
    <div class="tf-card p-4 lg:col-span-2">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 class="text-sm font-bold" style="color:var(--tf-text1);">本地三步式调仓执行台（先卖后买 · 严禁融资）</h3>
        <button type="button" id="gm-reload" class="tf-btn-outline px-3 py-1 text-xs">卖出后重算 / 刷新</button>
      </div>
      ${p.ledger_version?`<form id="gm-check" class="p-3 rounded-lg text-xs flex flex-wrap items-center justify-between gap-2 mb-3" style="background:var(--tf-subtle);border:1px solid var(--tf-border);">
        <div class="flex flex-wrap items-center gap-3">
          <label class="flex items-center gap-1.5 font-semibold">券商可用现金（USD） <input name="available" required type="number" min="0" step=".01" class="tf-input tf-num w-28"></label>
          <label class="flex items-center gap-1.5 cursor-pointer" style="color:var(--tf-text2);"><input type="checkbox" required> 已核实成交入账且无未清挂单</label>
        </div>
        <button type="submit" class="tf-btn-primary px-3 py-1.5">确认资金并重算</button>
      </form>`:''}
      <div id="gm-result" class="text-xs"></div>
    </div>
    <div class="space-y-3.5">
      <div class="tf-card p-4">
        <h3 class="text-sm font-bold mb-1.5" style="color:var(--tf-text1);">沙盒增量资金推演（不入账）</h3>
        <p class="text-[11px] mb-2.5" style="color:var(--tf-text2);">模拟月末入金后，同档死区内仅按正缺口买入低配资产，不卖存量。</p>
        <form id="gm-preview" class="flex gap-2 items-center">
          <input name="cash" required type="number" min="0" step=".01" placeholder="模拟新增资金（USD）" aria-label="模拟新增资金（USD）" class="tf-input tf-num flex-1 min-w-0">
          <button type="submit" class="tf-btn-outline px-3 py-1.5 text-xs shrink-0">模拟调仓</button>
        </form>
      </div>
      <details class="tf-card p-4 text-xs">
        <summary class="font-bold cursor-pointer" style="color:var(--tf-text1);">业务设置 · 固定死区 8%</summary>
        <form id="gm-settings" class="mt-3 space-y-2">
          <label class="block"><span class="text-[11px] block mb-0.5" style="color:var(--tf-text3);">分界日</span><input required name="start" type="date" class="tf-input tf-num w-full"></label>
          <label class="block"><span class="text-[11px] block mb-0.5" style="color:var(--tf-text3);">交易单位（股）</span><input required name="step" type="number" min="0.000001" max="1" step="any" class="tf-input tf-num w-full"></label>
          <label class="block"><span class="text-[11px] block mb-0.5" style="color:var(--tf-text3);">资金来源</span><select name="source" class="tf-select w-full"><option value="none">无新增资金</option><option value="posted">已入账资金</option></select></label>
          ${refs.map((ref,i)=>`<label class="flex items-center gap-1.5"><input type="checkbox" name="ref" value="${i}" ${cfg.linked_fund_ids?.includes(ref)?'checked':''}> 入金记录 ${i+1} · ${gmText(_m(ref))}</label>`).join('')}
          <button type="submit" class="tf-btn-primary w-full py-1.5">保存并重新核对资金</button>
        </form>
      </details>
    </div>
  </div>`;
}

let signalRequest=0;
async function loadSignals(){
  const root=_$('gm-signals'), id=++signalRequest;
  root.textContent='加载月末定档与监控数据…';
  const s=await apiGet('/api/gmas/signals');
  const [p,cfg,h]=await Promise.all(['rebalance','settings','signal-history'].map(k=>apiGet('/api/gmas/'+k)));
  if(id!==signalRequest) return;
  const a=s?.confirmed, w=gmTarget(a), mw=gmTarget(s?.monitor), cloud=window.__isCloudMode;
  if(!s?.quality||!p?.decision||!cfg||!Array.isArray(h?.entries)||
    (a&&!w)||a?.as_of!==h.entries.at(-1)?.as_of||a?.revision!==h.entries.at(-1)?.revision||
    (p.snapshot_id&&p.snapshot_id!==a?.snapshot_id)||(p.revision!=null&&p.revision!==cfg.revision)||
    (p.targets&&JSON.stringify(p.targets)!==JSON.stringify(w))){
    root.innerHTML='数据待核实 · 加载失败或快照不一致，已暂停执行。<button type="button" class="tf-btn-outline px-3 py-1 ml-2 text-xs">重试</button>';
    root.querySelector('button').onclick=loadSignals;
    return;
  }
  gmSignalsCache = s;
  updateGlobalStatusBar({dataAsOf:gmText(s.quality.as_of)});
  const age=Date.now()-Date.parse(p.quote_time);
  const fresh=age>=0&&age<600000;
  const missing=cloud?[]:(s.quality.missing_symbols||[]);
  const allowed=!window.__acceptanceReadOnly&&fresh&&!cloud&&w&&['pending','partial','deferred'].includes(a.execution_status)&&
    p.quote_time && p.quote_time===s.quality.fetched_at&&p.snapshot_id===a.snapshot_id&&p.execution_allowed===true&&s.quality.status==='ready'&&!s.issue&&!s.review_required;

  root.innerHTML=`
    <div class="flex flex-wrap items-center justify-between gap-2 mb-3.5">
      <div class="flex flex-wrap items-center gap-2">
        <h2 class="text-lg font-bold tracking-tight" style="color:var(--tf-text1);">GMAS 宏观状态机与调仓执行台</h2>
        <span class="text-xs px-2.5 py-0.5 rounded-full font-semibold" style="background:var(--tf-subtle);color:var(--tf-text2);border:1px solid var(--tf-border);">铁律：月中不交易，仅月末收盘定档</span>
      </div>
      <span class="text-xs tf-num" style="color:var(--tf-text3);">采集 ${gmText(window.__formatAsShanghaiGMT8 ? window.__formatAsShanghaiGMT8(s.quality.fetched_at) : s.quality.fetched_at)}</span>
    </div>

    <div class="grid grid-cols-1 lg:grid-cols-2 gap-3.5 mb-3.5">
      <article class="hero" style="margin-bottom:0">
        <div class="flex justify-between items-center text-xs font-semibold mb-1.5">
          <span style="color:var(--tf-text3);">GMAS · 最近正式定档　${gmText(a?.as_of)}</span>
          <span class="px-2 py-0.5 rounded-full" style="background:${a?'var(--tf-pos-bg);color:var(--tf-pos)':'var(--tf-subtle);color:var(--tf-text2)'}">${a ? '已确认' : '尚未到分界日'}</span>
        </div>
        <h2 class="text-lg font-bold" style="color:var(--tf-text1);">${a?gmText(a.gear)+' · '+gmLabel(a.scenario):'暂无正式定档'}</h2>
        <p class="text-xs mt-1.5 tf-num" style="color:var(--tf-text2);">执行日 ${gmText(a?.deferred_to||a?.execution_date)} · ${cloud?'云端只读':gmLabel(a?.execution_status)} · <strong style="color:${allowed?'var(--tf-pos)':'var(--tf-text2)'}">${allowed?'可按清单手动执行':'不可执行'}</strong></p>
        ${!a?'<p class="text-xs mt-1" style="color:var(--tf-text3);">等待正式定档 · 实盘分界日 '+gmText(cfg.v2_start_date)+'</p>':''}
        ${s.issue||!['ready','provisional'].includes(s.quality.status)?'<p class="note mt-2">数据待核实 · 暂停执行</p>':''}
        ${w?`<div class="grid grid-cols-5 gap-1.5 mt-2.5 tf-num text-xs">${w.map((v,i)=>'<div class="p-1.5 rounded text-center" style="background:var(--tf-subtle);border:1px solid var(--tf-border);"><div style="color:var(--tf-text3);font-size:11px;">'+gmAssets[i]+'</div><div class="font-bold">'+gmPercent(v)+'</div></div>').join('')}</div>`:''}
        <p class="text-xs mt-2.5 tf-num" style="color:var(--tf-text2);">定档漂移 ${gmPercent(p.drift)} · 最新漂移 ${gmPercent(p.latest_drift)} · 死区 8% · ${cloud?'资金信息已隐藏':gmLabel(cfg.cash_source)}</p>
        <p class="note mt-2">${p.execution_allowed&&!fresh?"报价失效，请刷新":gmLabel(p.decision)} · ${gmLabel(p.block_reason||p.reason||s.issue||a?.scenario||(!a&&s.quality.as_of<cfg.v2_start_date&&['ready','provisional'].includes(s.quality.status)?'before_start':null))} ${a?.defer_suggested?'FOMC 建议顺延，待确认':''}</p>
        ${allowed?gmOrders(p):''}
      </article>

      <article class="hero-monitor" style="margin-bottom:0">
        <div class="flex justify-between items-center text-xs font-semibold mb-1.5">
          <span style="color:var(--tf-brand);">监控候选（预计值） · 数据日 ${gmText(s.quality.as_of)}</span>
          <span class="tf-num px-2 py-0.5 rounded-full" style="background:var(--tf-pos-bg);color:var(--tf-pos);">宏观分 ${gmText(s.monitor?.macro?.score)}</span>
        </div>
        <h3 class="text-lg font-bold" style="color:var(--tf-brand);">${gmText(s.monitor?.gear)} · ${gmLabel(s.monitor?.scenario)}</h3>
        <p class="text-xs mt-1" style="color:var(--tf-text2);">质量状态：${s.quality.status==='partial'?'数据不全':gmLabel(s.quality.status)} · 仅供观察，月末收盘正式定档</p>
        ${mw?`<div class="mt-2.5 flex flex-wrap items-center gap-2"><span class="inline-block px-2 py-0.5 rounded text-[11px] font-semibold" style="background:var(--tf-warn-bg);color:var(--tf-warn);border:1px solid rgba(180,83,9,0.22);">预计目标配置</span><span class="text-[11px]" style="color:var(--tf-text3);">仅供参考，月末收盘后正式生效</span></div><div class="grid grid-cols-5 gap-1.5 mt-2 tf-num text-xs">${mw.map((v,i)=>'<div class="p-1.5 rounded text-center" style="background:var(--tf-subtle);border:1px solid var(--tf-border);"><div style="color:var(--tf-text3);font-size:11px;">'+gmAssets[i]+'</div><div class="font-bold">'+gmPercent(v)+'</div></div>').join('')}</div>`:''}
        ${missing.length?'<p class="note mt-2">'+missing.map(k=>gmText(k)+' · '+gmText(s.quality.reasons?.[k])).join(' / ')+'</p>':''}
      </article>
    </div>

    ${gmWaterfall(s)}
    ${gmDimensions(s)}
    <div id="gm-error" role="alert"></div>
    ${gmLocal(cfg,p)}
    <details class="tf-card p-3.5 text-xs mb-3">
      <summary class="font-bold cursor-pointer" style="color:var(--tf-text1);">正式月末历史 · ${h.entries.length} 条</summary>
      <div class="mt-2 space-y-1 tf-num" style="color:var(--tf-text2);">${h.entries.slice().reverse().map(r=>gmText(r.as_of)+' · '+gmText(r.gear)+' · '+gmLabel(r.scenario)+' · 修订 '+gmText(r.revision)).join('<br>')||'暂无历史记录'}</div>
    </details>
    <a class="text-xs font-semibold underline" style="color:var(--tf-brand);" href="#review/archive">查看 v1.3.1 只读归档 →</a>`;

  if(cloud||window.__acceptanceReadOnly) return;
  if(allowed) setTimeout(()=>{
    if(id!==signalRequest) return;
    ++signalRequest;
    root.innerHTML='清单需刷新，请重新核对资金。<button type="button" class="tf-btn-outline px-3 py-1 ml-2 text-xs">刷新</button>';
    root.querySelector('button').onclick=loadSignals;
  },Math.min(60000,600000-age));
  const reloadBtn = _$('gm-reload');
  if (reloadBtn) reloadBtn.onclick=loadSignals;
  const form=_$('gm-settings');
  if (form) {
    form.elements.start.value=cfg.v2_start_date;
    form.elements.step.value=cfg.quantity_step;
    form.elements.source.value=cfg.cash_source;
  }
  root.onsubmit=async e=>{
    e.preventDefault();
    if(id!==signalRequest) return;
    const data=new FormData(e.target);
    const preview=e.target.id==='gm-preview';
    const step=Number(data.get('step'));
    const body=preview?{cash_source:'simulated',new_cash:Number(data.get('cash'))}:
      e.target===form?{revision:cfg.revision,v2_start_date:data.get('start'),quantity_step:step,
        allow_fractional_shares:step<1,cash_source:data.get('source'),
        linked_fund_ids:data.get('source')==='posted'?data.getAll('ref').map(i=>cfg.fund_refs[i]):[]}:
      {revision:cfg.revision,reconciliation:{ledger_version:p.ledger_version,pending:false,available:Number(data.get('available'))}};
    root.querySelectorAll('button').forEach(b=>b.disabled=true);
    _$('gm-result').textContent='';
    const res=await apiPost('/api/gmas/'+(preview?'rebalance/preview':'settings/update'),body);
    if(id!==signalRequest) return;
    root.querySelectorAll('button').forEach(b=>b.disabled=false);
    if(!preview) {
      await loadSignals();
      if(!res.ok) window.alert('保存失败，请核对 '+(res.data?.error_code||'网络连接'));
      return;
    }
    _$('gm-result').innerHTML=res.ok&&res.data?.simulation&&res.data.snapshot_id===a?.snapshot_id?
      '<h3>模拟结果 · 不入账，不可执行</h3>'+gmOrders(res.data):'模拟失败，请刷新并核对行情';
  };
}

// --- tab: review ---
// GMAS review and read-only archive. Never render a previous period's late response.
    var __lazyLoaded = { signals: false, review: false };
    let gmReviewMode = 'live', gmRequest = 0, gmFamilyChart;
    const gmLive = document.getElementById('reviewLivePanel');
    const gmStress = document.getElementById('reviewStressPanel');
    const grEscape = value => String(value ?? '—').replace(/[&<>"']/g,
      c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const grPct = n => Number.isFinite(n) ? (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(2)+'%' : '—';
    const grPctPlain = n => Number.isFinite(n) ? n.toFixed(2)+'%' : '—';
    const grCard = (title,content) => '<div class="tf-card p-4 mb-4 text-xs">'+
      '<h3 class="text-sm font-bold mb-2.5" style="color:var(--tf-text1)">'+grEscape(title)+'</h3>'+content+'</div>';
    const grTiles = (rows, colsClass='grid-cols-2 lg:grid-cols-4') => '<div class="grid '+colsClass+' gap-3 mb-4 tf-num">'+rows.map(([k,v,col])=>
      '<div class="tf-card p-3.5"><div class="text-[11px] font-semibold" style="color:var(--tf-text3)">'+grEscape(k)+
      '</div><div class="mt-1 text-lg sm:text-xl font-bold text-left" style="color:'+(col||'var(--tf-text1)')+';overflow-wrap:anywhere">'+grEscape(v)+'</div></div>').join('')+'</div>';
    function grTable(head,rows,rightFrom=1) {
      if (!rows.length) return '<p class="text-xs" style="color:var(--tf-text3)">暂无记录</p>';
      return '<div class="overflow-x-auto rounded-lg" style="border:1px solid var(--tf-border);max-height:360px"><table class="w-full text-xs tf-num whitespace-nowrap">'+
        '<thead style="position:sticky;top:0;background:var(--tf-subtle)"><tr>'+head.map((k,i)=>'<th class="py-2 px-3 '+(i>=rightFrom?'text-right':'text-left')+'">'+grEscape(k)+'</th>').join('')+
        '</tr></thead><tbody>'+rows.map(row=>'<tr class="border-b" style="border-color:var(--tf-border)">'+row.map((v,i)=>'<td class="py-2 px-3 '+(i>=rightFrom?'text-right':'text-left')+'">'+grEscape(v)+'</td>').join('')+
        '</tr>').join('')+'</tbody></table></div>';
    }
    function accountReviewTiles(r, live) {
      const valid = (!r?.status || r.status === 'ready') && !r?.reason
        && Number.isFinite(r?.real_twr) && r.real_twr >= -100
        && (r.real_mwrr == null || Number.isFinite(r.real_mwrr));
      if (!valid) return [['账户收益','数据待核实','var(--tf-warn)']];
      const rows = [
        ['账户 TWR', grPct(r.real_twr), r.real_twr >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)'],
        ['账户 MWRR', grPct(r.real_mwrr), r.real_mwrr >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)'],
      ];
      if (live) rows.push(['理论跟踪差', Number.isFinite(r.tracking_gap) ? (r.tracking_gap >= 0 ? '+' : '−') + Math.abs(r.tracking_gap).toFixed(2) + '%' : '—', 'var(--tf-brand)']);
      if (!window.__isCloudMode && [r.nav,r.net_flow,r.pnl].every(Number.isFinite)) {
        rows.push(['期末净值',_usd(r.nav),''],['区间净入金',_usd(r.net_flow),''],['区间盈亏',_usd(r.pnl), r.pnl >= 0 ? 'var(--tf-pos)' : 'var(--tf-neg)']);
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
      const pBar=document.getElementById('reviewPeriodBar');
      panel.textContent='读取复盘数据…';
      try {
        if (gmReviewMode==='archive') {
          if (pBar) pBar.classList.remove('hidden');
          const [meta,hist,res,rev]=await Promise.all(['meta','signal-history','reserve','review?period='+period]
            .map(key=>apiGet('/api/archive/v131/'+key)));
          if (n!==gmRequest) return;
          const entries = (hist?.entries||[]).slice().reverse();
          panel.innerHTML=
            '<div class="tf-card p-3.5 mb-4 text-xs flex flex-wrap items-center justify-between gap-2" style="background:var(--tf-subtle);">'
            + '<span class="font-semibold" style="color:var(--tf-text1);">🔒 v1.3.1 只读归档 · 截至 '+grEscape(meta?.cutoff||'未知')+'（'+(meta?.source==='frozen'?'冻结副本':'依据截止日前记录推导')+(meta?.complete?'':' · 归档不完整，缺项不补写')+'）</span>'
            + '<span class="tf-num" style="color:var(--tf-text3);">recorded 信号 '+entries.length+' 条</span></div>'
            + grTiles([...accountReviewTiles(rev, false),
              ['历史投弹笔数',res?.count != null ? res.count+' 笔' : '—',''],
              ['备弹池已用',grPctPlain(res?.pct),'var(--tf-gold-text)'],
              ['备弹池余额',_usd(res?.reserve_pool),'']])
            + grCard('信号时间线',grTable(['日期','来源','S','倍率 M','风险 RR','VIX','投弹信号'],
              entries.map(r=>[r.date,({recorded:'原始',reconstructed:'补算',derived:'推导'})[r.source]||'来源未知',
                r.S,r.signal_M??r.M,r.RR,r.vix,grPctPlain(r.bomb_signal_pct)]), 2));
          return;
        }
        const r=await apiGet('/api/gmas/review?period='+period);
        if (n!==gmRequest) return;
        if (!r || r.status!=='ready') {
          if (r?.not_started===true) {
            if (pBar) pBar.classList.add('hidden');
            panel.innerHTML =
              '<div class="tf-card p-6 space-y-4">'
              + '<div class="flex flex-wrap items-center gap-2.5">'
              + '<span class="text-xs px-2.5 py-1 rounded-full font-semibold" style="background:var(--tf-brand-soft);color:var(--tf-brand);border:1px solid var(--tf-brand);">预切盘准备就绪</span>'
              + '<h3 class="text-base font-bold" style="color:var(--tf-text1);">GMAS 实盘复盘将于 '+grEscape(r.start||'2027-01-04')+' 切盘执行后自动开启</h3></div>'
              + '<p class="text-xs leading-relaxed" style="color:var(--tf-text2);">GMAS 实盘尚未开始 · 预计启用日期 '+grEscape(r.start||'2027-01-04')+'（已自动隐藏无效周期筛选按钮）。月末收盘将自动锁定首个正式档位。</p>'
              + '<div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-semibold">'
              + '<div class="p-3 rounded-lg" style="background:var(--tf-pos-bg);color:var(--tf-pos);">✓ 1. V2.0 引擎与公开预计算已上线</div>'
              + '<div class="p-3 rounded-lg" style="background:var(--tf-gold-bg);color:var(--tf-gold-text);">● 2. 待月末收盘确认首个正式档位</div>'
              + '<div class="p-3 rounded-lg" style="background:var(--tf-subtle);color:var(--tf-text2);">○ 3. 待分界日核对资金执行首调</div></div>'
              + '<div class="flex flex-wrap gap-2.5 pt-1">'
              + '<button type="button" class="tf-btn-primary px-4 py-2 text-xs" onclick="window.__reviewSubTab && window.__reviewSubTab(\'backtest\')">查看 GMAS 20年家庭版回测 →</button>'
              + '<button type="button" class="tf-btn-outline px-4 py-2 text-xs" onclick="window.__reviewSubTab && window.__reviewSubTab(\'stress\')">查看 7 大极端情景与蒙特卡洛压测 →</button>'
              + '<button type="button" class="tf-btn-outline px-4 py-2 text-xs" onclick="window.__reviewSubTab && window.__reviewSubTab(\'archive\')">查阅 v1.3.1 历史归档 →</button>'
              + '</div></div>';
          } else {
            if (pBar) pBar.classList.remove('hidden');
            panel.innerHTML = grCard('GMAS 实盘复盘', '<p class="text-xs" style="color:var(--tf-warn);">数据待核实 · 暂无有效的 GMAS 实盘复盘数据（执行纪律：未知）。</p>');
          }
          return;
        }
        if (pBar) pBar.classList.remove('hidden');
        const names={cash_fill:'增量补缺',initial_transition:'首次切换',gear_change:'换挡',exit:'退出',hold:'死区内',drift:'越界'};
        const states={completed:'完成',partial:'部分',deferred:'顺延',exception:'异常',skipped:'跳过'};
        panel.innerHTML=
          '<div class="text-xs mb-3" style="color:var(--tf-text2);">实盘区间：'+grEscape(r.start)+' 至 '+grEscape(r.end)+' · '
          +(r.waiting_confirmation?'等待正式定档 · ':'')+'理论组合按执行日收盘价、碎股与单边 5bp 核算。</div>'
          + grTiles([...accountReviewTiles(r, true),
            ['执行纪律',r.discipline_score==null?'未知':grPctPlain(r.discipline_score),''],
            ['死区免交易率',grPctPlain(r.hold_pct),'var(--tf-brand)'],
            ['换挡 / 执行批次',(r.switches??0)+' / '+(r.batches??0),''],
            ['平均漂移',grPctPlain(r.avg_drift==null?null:100*r.avg_drift),''],
            ['未关联交易',r.unlinked != null ? r.unlinked+' 笔' : '—', r.unlinked ? 'var(--tf-warn)' : 'var(--tf-pos)'],
            ...(window.__isCloudMode ? [] : [['费用',_usd(r.fees),'']]),
          ], 'grid-cols-2 lg:grid-cols-5')
          + (window.__isCloudMode?'':grCard('正式月末档位与执行批次对账表',grTable(['执行日','档位迁移','决策原因','定档漂移','执行状态','关联记录'],
            (r.snapshots||[]).map(s=>[s.date,(s.previous||'—')+' → '+s.gear,names[s.reason]||'未知',
              grPctPlain(s.drift==null?null:s.drift*100),states[s.status]||'未知',Object.keys(s.refs).map(i=>'#'+i).join(' ')||'—']), 3))
            + grCard('成交归因',grTable(['记录','日期','标的','方向','类型','佣金','执行批次'],(r.records||[]).map(t=>
              ['#'+t.index,t.date,t.symbol,t.action,t.type,_usd(t.commission),t.batch_id||'未关联']), 5)));
      } catch(e) { if(n===gmRequest) panel.textContent='无法加载复盘。'; }
    }

    async function loadStressTest() {
      const n=++gmRequest;
      gmStress.textContent='加载联合路径…';
      const d=await apiGet('/api/gmas/stress-test');
      if (n!==gmRequest) return;
      if (d?.status!=='ready') {
        gmStress.textContent='数据待核实 · 缺少现金、持仓或五资产收盘行情，暂无可用压测。';
        return;
      }
      const keys=['current','G1','G2','G3','G4'],labels=['当前持仓','G1 进取','G2 常规','G3 防御','G4 危机'];
      const order=['流动性危机','科技下跌','月中暴跌','利率冲击','双锚承压','高波震荡','换挡后反弹'];
      const scenEntries = Object.entries(d.scenarios || {}).sort((a,b)=>{
        const ia=order.indexOf(a[0]), ib=order.indexOf(b[0]);
        return (ia===-1?99:ia)-(ib===-1?99:ib);
      });
      const scenTable = '<div class="overflow-x-auto"><table class="w-full text-xs tf-num" style="border-collapse:separate;border-spacing:4px">'
        + '<thead><tr style="color:var(--tf-text3)"><th class="text-left py-1.5 px-2">压力情景</th>'
        + labels.map(l=>'<th class="text-right px-2">'+l+'</th>').join('')+'</tr></thead><tbody>'
        + scenEntries.map(([name, vals]) => '<tr><td class="font-semibold py-1.5 px-2 whitespace-nowrap">'+grEscape(name)+'</td>'
          + keys.map(k => {
            const v = vals?.[k];
            if (!Number.isFinite(v)) return '<td class="text-right py-1.5 px-2 rounded" style="background:var(--tf-subtle);color:var(--tf-text3)">—</td>';
            const mag = Math.min(1, Math.abs(v) / 30);
            const alpha = _isDarkTheme() ? (0.12 + mag * 0.42) : (0.06 + mag * 0.30);
            const bg = v < -0.01 ? 'rgba(200,51,51,'+alpha.toFixed(2)+')' : (v > 0.01 ? 'rgba(13,122,95,'+alpha.toFixed(2)+')' : 'var(--tf-subtle)');
            const col = v < -0.01 ? 'var(--tf-neg)' : (v > 0.01 ? 'var(--tf-pos)' : 'var(--tf-text3)');
            return '<td class="text-right py-1.5 px-2.5 rounded font-bold" style="background:'+bg+';color:'+col+'">'+grPct(v)+'</td>';
          }).join('')+'</tr>').join('') + '</tbody></table></div>';

      const allVals = keys.flatMap(k => {
        const p = d.percentiles?.[k] || {};
        return [p.p05, p.p95, p.tail].filter(Number.isFinite);
      });
      const maxAbs = Math.ceil(Math.max(15, ...allVals.map(Math.abs)) / 5) * 5;
      const toPctPos = v => Math.max(1, Math.min(99, 50 + (v / maxAbs) * 46));
      const mcScaleRow = '<div class="grid grid-cols-12 items-center gap-2 pt-1 text-[10px]" style="color:var(--tf-text3)">'
        + '<div class="col-span-3 sm:col-span-2"></div>'
        + '<div class="col-span-6 sm:col-span-7 flex justify-between px-0.5">'
        + '<span>−'+maxAbs+'%</span><span>−'+(maxAbs/2)+'%</span><span class="font-bold">0%</span><span>+'+(maxAbs/2)+'%</span><span>+'+maxAbs+'%</span>'
        + '</div><div class="col-span-3"></div></div>';
      const mcBands = '<div class="space-y-2.5 tf-num text-xs mb-4">'
        + keys.map((k, idx) => {
          const p = d.percentiles?.[k] || {};
          if (!Number.isFinite(p.p05) || !Number.isFinite(p.p95)) return '';
          const left = toPctPos(p.p05), right = toPctPos(p.p95);
          const med = toPctPos(p.p50 || 0), tail = toPctPos(p.tail ?? p.p05);
          return '<div class="grid grid-cols-12 items-center gap-2">'
            + '<div class="col-span-3 sm:col-span-2 font-semibold">'+labels[idx]+'</div>'
            + '<div class="col-span-6 sm:col-span-7 h-5 rounded relative" style="background:var(--tf-subtle);">'
            + '<div class="absolute top-0 bottom-0 left-1/2 border-l border-dashed" style="border-color:var(--tf-text3);"></div>'
            + '<div class="absolute top-1 bottom-1 rounded" style="left:'+left.toFixed(1)+'%;width:'+Math.max(1.5, right-left).toFixed(1)+'%;background:linear-gradient(90deg,var(--tf-neg),var(--tf-pos));opacity:0.48;"></div>'
            + '<div class="absolute top-0 bottom-0 w-0.5" style="left:'+med.toFixed(1)+'%;background:var(--tf-brand);"></div>'
            + '<div class="absolute top-1.5 w-2 h-2 rounded-full" style="left:calc('+tail.toFixed(1)+'% - 4px);background:var(--tf-neg);"></div>'
            + '</div>'
            + '<div class="col-span-3 text-right text-[11px]" style="color:var(--tf-text2);">P05 '+grPct(p.p05)+' · 尾损 '+grPct(p.tail)+'</div>'
            + '</div>';
        }).join('') + mcScaleRow + '</div>';

      gmStress.innerHTML =
        grCard('7 大固定持仓情景冲击矩阵 · '+grEscape(d.as_of)+'（计入现金 · QLD 按纳指日波动 2 倍逐日复合）', scenTable)
        + grCard('联合路径分布 · 30 交易日蒙特卡洛（'+(d.assumptions?.paths||2000)+' 条路径 · '+(d.assumptions?.block||5)+' 日同步区块 · 种子 '+(d.assumptions?.seed||20270104)+'）',
          '<p class="text-[11px] mb-3" style="color:var(--tf-text3)">彩带：P05 ~ P95 收益区间 · 竖虚线：0% · 紫竖线：中位数 P50 · 红圆点：最低 5% 路径平均收益（CVaR 尾损）。蒙特卡洛使用五资产实际复权日收益。</p>'
          + mcBands
          + grTable(['组合','P05','中位数 P50','P95','亏损概率','回撤 P05','CVaR 尾损'], keys.map((p,i)=>
            [labels[i],...['p05','p50','p95','loss','dd05','tail'].map(k=>k==='loss'?grPctPlain(d.percentiles[p][k]):grPct(d.percentiles[p][k]))])));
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
        let btScale='logarithmic';
        const render=recurring=>{
          const key=recurring?'recurring':'data',data=summary[key]||d.recurring, metrics=data.metrics,rows=nav[key];
          const fmt=a=>a.map(x=>'<span class="inline-block px-1.5 py-0.5 rounded mr-1.5 mb-1 tf-num" style="background:var(--tf-subtle);border:1px solid var(--tf-border)">'+grEscape(x.join(' · '))+'</span>').join('');
          const weightsByDate=new Map(weights[key].map(w=>[w.date,w]));
          panel.innerHTML=
            '<div class="tf-card p-4 mb-4 flex flex-wrap items-center justify-between gap-3">'
            + '<div class="text-xs space-y-1"><div class="text-sm font-bold" style="color:var(--tf-text1)">家庭稳健版 20 年公开回测（'+grEscape(summary.start)+' 至 '+grEscape(summary.end)+'）</div>'
            + '<div style="color:var(--tf-text2)">模拟初始资金 $'+grEscape(Number(d.initial).toLocaleString('en-US'))+(recurring?' + 每月追加 $'+grEscape(Number(data.monthly).toLocaleString('en-US')):'（一次性投入无追加）')+' · 整股交易 · 单边 '+(d.one_way_fee*10000)+'bp</div></div>'
            + '<div class="flex items-center gap-2">'
            + '<label class="sr-only" for="gmFlow">现金流</label>'
            + '<select id="gmFlow" class="tf-select"><option>一次性投入</option><option>持续入金</option></select>'
            + '</div></div>'
            + grTiles([
              ['年化复合收益 (CAGR)', grPct(metrics.cagr*100), 'var(--tf-pos)'],
              ['20年最大回撤', grPct(metrics.max_drawdown*100), 'var(--tf-neg)'],
              ['年化波动率', grPctPlain(metrics.volatility*100), ''],
              ['总调仓次数', trades[key].length+' 次', 'var(--tf-brand)'],
            ])
            + grCard('归一化净值曲线（家庭稳健版 vs QQQ vs QLD）',
              '<div class="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs">'
              + '<div class="flex gap-3 tf-num"><span class="font-bold" style="color:var(--tf-brand)">— 家庭稳健版</span><span style="color:#2563EB">— QQQ</span><span style="color:var(--tf-gold-text)">-- QLD</span></div>'
              + '<div class="tf-seg"><button type="button" class="tf-seg-btn '+(btScale==='linear'?'is-active':'')+'" data-fam-scale="linear">线性</button><button type="button" class="tf-seg-btn '+(btScale==='logarithmic'?'is-active':'')+'" data-fam-scale="logarithmic">对数</button></div></div>'
              + '<div style="height:300px"><canvas id="gmFamilyChart"></canvas></div>')
            + grCard('早期历史代理区间披露','<div class="text-xs leading-relaxed space-y-1.5" style="color:var(--tf-text2)"><div><strong style="color:var(--tf-text1)">QQQM：</strong>'+fmt(d.audit.qqqm)+'</div><div><strong style="color:var(--tf-text1)">BOXX：</strong>'+fmt(d.audit.boxx)+'</div>'+
              '<div><strong style="color:var(--tf-text1)">信用因子：</strong>早期使用 LQD/IEF；HYG 20 / 63 / 99 日窗口启用日 <span class="tf-num">'+grEscape([d.audit.hyg_20,d.audit.hyg_63,d.audit.hyg_99].join(' / '))+'</span></div></div>')
            + grCard('月末实际持仓权重',grTable(['月末','信号',...d.assets,'现金'],signals[key].slice().reverse().map(s=>{
              const w=weightsByDate.get(s.date);return [s.date,s.gear||'缺值',...[...w.actual,w.cash].map(x=>grPctPlain(100*x))];
            }), 2))
            + grCard('模拟调仓明细（以初始本金为单位）',grTable(['日期','信号日','原因','卖出','买入','成本'],
              trades[key].slice().reverse().map(t=>[t.date,t.signal,t.reason,...[t.sell,t.buy,t.fee].map(x=>x.toFixed(5))]), 3));
          const select=document.getElementById('gmFlow');
          select.selectedIndex=Number(recurring);
          select.onchange=()=>render(select.selectedIndex===1);
          panel.querySelectorAll('[data-fam-scale]').forEach(btn=>{
            btn.onclick=()=>{ btScale=btn.dataset.famScale; render(recurring); };
          });
          if(gmFamilyChart) gmFamilyChart.destroy();
          if(typeof Chart==='undefined') {document.getElementById('gmFamilyChart').parentNode.textContent='图表组件暂不可用';return;}
          const brandCol = _tfVar('--tf-brand', '#3B2E68');
          const tickCol = _tfVar('--tf-text3', '#64748B');
          const qldCol = _isDarkTheme() ? '#D4B76A' : '#A6842B';
          const logChoices = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];
          gmFamilyChart=new Chart(document.getElementById('gmFamilyChart'),{
            type:'line',
            data:{
              labels:rows.map(r=>r.date),
              datasets:['nav','QQQ','QLD'].filter(k=>rows.every(r=>Number.isFinite(r[k]))).map((k,i)=>({
                label:k==='nav'?'家庭稳健版':k,
                borderColor:[brandCol,'#2563EB',qldCol][i],
                borderDash:k==='QLD'?[5,3]:[],
                borderWidth:k==='nav'?2.2:1.5,
                pointRadius:0,
                data:rows.map(r=>r[k])
              }))
            },
            options:{
              animation:false, maintainAspectRatio:false,
              interaction:{intersect:false,mode:'index'},
              plugins:{legend:{display:false}},
              scales:{
                x:{grid:{display:false},ticks:{color:tickCol,maxTicksLimit:8,font:{size:11}}},
                y:{
                  type:btScale,
                  grid:{color:'rgba(148,163,184,0.18)'},
                  afterBuildTicks: btScale==='logarithmic' ? function(axis){
                    axis.ticks = logChoices.filter(v => v >= axis.min * 0.9 && v <= axis.max * 1.1).map(v => ({value: v}));
                  } : undefined,
                  ticks:{color:tickCol,font:{size:11},callback:v=>v+'x'}
                }
              }
            }
          });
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
        // Fix backtest default period btn active class
      if (q === '10y' || q === '20y' || q === '30y') {
          __backtestState.period = q;
          document.querySelectorAll('.backtest-period-btn').forEach(function (b) {
            b.classList.toggle('is-active', b.getAttribute('data-bt-period') === q);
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
        t.style.color = on ? 'var(--tf-brand)' : 'var(--tf-text3)';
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
        { label: '夏普比率', val: m.sharpe != null ? String(m.sharpe) : '--', color: 'var(--tf-brand)' }
      ];
      el.innerHTML = cards.map(function (c) {
        return '<div class="tf-card p-3.5" style="background:var(--tf-card);">'
          + '<div class="text-xs" style="color:var(--tf-text3);">' + c.label + '</div>'
          + '<div class="text-xl font-bold mt-1 text-left" style="color:' + c.color + ';">' + c.val + '</div></div>';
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
        return '<div class="rounded-lg p-3" style="background:var(--tf-subtle);border:1px solid var(--tf-border);">'
          + '<div class="text-[11px]" style="color:var(--tf-text3);">' + c.label + '</div>'
          + '<div class="text-base font-bold mt-1 text-left" style="color:var(--tf-text1);">' + c.val + '</div></div>';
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
        return '<div class="p-3 rounded-lg priority-high" style="background:var(--tf-subtle);border:1px solid var(--tf-border);border-left:3.5px solid var(--tf-neg);">'
          + '<div class="text-xs font-bold" style="color:var(--tf-neg);">#' + (i + 1) + '  −' + d.drawdown_pct + '%</div>'
          + '<div class="text-[11px] mt-1" style="color:var(--tf-text2);">峰值 → 谷底：' + (d.peak_date || '') + ' → ' + (d.trough_date || '') + '</div>'
          + '<div class="text-[11px]" style="color:var(--tf-text3);">Duration：' + (d.duration_days != null ? d.duration_days + '天' : '—') + ' · Recovery：' + recDays + '（' + recStr + '）</div>'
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
        b.style.background = on ? 'var(--tf-brand)' : 'var(--tf-card)';
        b.style.color = on ? 'var(--tf-brand-fg)' : 'var(--tf-brand)';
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
              { label: '组合 (回测)', data: mds.series[0], borderColor: _tfVar('--tf-brand', '#3B2E68'), backgroundColor: 'rgba(59,46,104,0.08)', fill: true, tension: 0.3, borderWidth: 2, pointRadius: 0 },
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
              borderColor: _tfVar('--tf-brand', '#3B2E68'),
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
              var on = b.dataset.rp === rp;
              b.classList.toggle('is-active', on);
              b.classList.toggle('review-period-active', on);
              b.style.background = ''; b.style.color = '';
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
              b.classList.toggle('is-active', on);
            });
            document.querySelectorAll('.backtest-nav-range-btn').forEach(function(b) {
              var on = b.getAttribute('data-bt-range') === 'all';
              b.style.background = on ? 'var(--tf-brand)' : 'var(--tf-card)';
              b.style.color = on ? 'var(--tf-brand-fg)' : 'var(--tf-brand)';
            });
            document.querySelectorAll('.backtest-nav-scale-btn').forEach(function(b) {
              var on = b.getAttribute('data-bt-scale') === 'linear';
              b.style.background = on ? 'var(--tf-brand)' : 'var(--tf-card)';
              b.style.color = on ? 'var(--tf-brand-fg)' : 'var(--tf-brand)';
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
              b.style.background = on ? 'var(--tf-brand)' : 'var(--tf-card)';
              b.style.color = on ? 'var(--tf-brand-fg)' : 'var(--tf-brand)';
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
              b.style.background = on ? 'var(--tf-brand)' : 'var(--tf-card)';
              b.style.color = on ? 'var(--tf-brand-fg)' : 'var(--tf-brand)';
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
              b.style.background = on ? 'var(--tf-brand)' : 'var(--tf-card)';
              b.style.color = on ? 'var(--tf-brand-fg)' : 'var(--tf-brand)';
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
              b.classList.toggle('is-active', b.dataset.period === sp);
              b.style.background = ''; b.style.color = '';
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
              document.querySelectorAll('.trade-type-filter-btn[data-type]:not([data-type="__all__"]):not(.hidden)').forEach(function (b) {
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
      var syncBtnEl = document.getElementById('btnSyncCorpActions');
      if (syncBtnEl && (window.__isCloudMode || window.__acceptanceReadOnly)) syncBtnEl.style.display = 'none';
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
