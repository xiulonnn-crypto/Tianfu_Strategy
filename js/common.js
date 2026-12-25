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
