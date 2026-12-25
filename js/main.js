// js/main.js — ES module (split sources: js/common.js + js/tabs/*.js)

// --- tab: common ---
// ========== API 基地址 ==========
    const API_BASE = (window.location.protocol === 'file:' || window.location.port === '') ? 'http://localhost:1001' : '';
    function debugLog() {}  // 已移除 debug 面板，保留空函数避免报错

    // ========== 状态 ==========
    let currentPeriod = '1y';
    let chartCompareMode = 'qqq';  // 'bench' | 'qqq' | 'dca' | 'all'
    let heatmapCompareMode = 'selected';  // 'selected' | 'all'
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
    let allocationDataAsOf = '';  // 价格基准日
    let chartSignalHistory = null;

    function updateGlobalStatusBar(opts) {
      opts = opts || {};
      var timeEl = document.getElementById('globalStatusTime');
      var verEl = document.getElementById('globalStatusVersion');
      var modeEl = document.getElementById('globalStatusMode');
      if (timeEl) {
        var asOf = opts.dataAsOf || '--';
        timeEl.innerHTML = '<span class="global-status-dot" style="background:#7CFC9B;"></span>行情基准日：' + asOf;
      }
      if (verEl) {
        var ver = window.__cloudDataVersion || window.__localDataVersion || opts.version || '--';
        verEl.innerHTML = '<i class="fas fa-database" style="opacity:.85;margin-right:4px;"></i>数据版本：' + ver;
      }
      if (modeEl) {
        if (window.__acceptanceReadOnly) {
          modeEl.textContent = '只读验收模式';
        } else if (window.__isCloudMode) {
          modeEl.innerHTML = '<i class="fas fa-lock" style="opacity:.85;margin-right:4px;"></i>云端只读 · 金额脱敏';
        } else {
          modeEl.innerHTML = '<i class="fas fa-unlock" style="opacity:.85;margin-right:4px;"></i>本地全功能模式';
        }
      }
    }

    function _heatColor(v) {
      if (v === null || v === undefined) return '#fafafa';
      var max = 12, t = Math.max(-1, Math.min(1, v / max));
      function mix(a, b, f) {
        return 'rgb(' + a.map(function(x, i) { return Math.round(x + (b[i] - x) * f); }).join(',') + ')';
      }
      if (t >= 0) return mix([243, 243, 243], [45, 138, 94], t);
      return mix([243, 243, 243], [214, 69, 69], -t);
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
      var sourceMap = { bench: ['60/25/15', 'bench'], qqq: ['QQQ', 'qqq'], dca: ['DCA', 'dca'] };
      var modes = heatmapCompareMode === 'all' ? ['bench', 'qqq', 'dca'] : [chartCompareMode];
      var rows = portfolioRows.map(function(r) { return Object.assign({}, r, { year: '组合 · ' + r.year }); });
      modes.forEach(function(mode) {
        var source = sourceMap[mode];
        if (source && chart) rows = rows.concat(rowsFromSeries(source[0], chart[source[1]], chart.dates));
      });
      if (!rows.length) {
        tbl.innerHTML = '<tbody><tr><td class="text-sm" style="color:var(--benchmark-gray);">暂无数据</td></tr></tbody>';
        return;
      }
      var months = ['1月','2月','3月','4月','5月','6月','7月','8月','9月','10月','11月','12月'];
      var head = '<thead><tr><th class="heat-year">年份</th>';
      months.forEach(function(m) { head += '<th>' + m + '</th>'; });
      head += '<th style="color:var(--deep-purple);">全年</th></tr></thead>';
      var body = '<tbody>';
      rows.forEach(function(row) {
        body += '<tr><td class="heat-year">' + row.year + '</td>';
        (row.months || []).forEach(function(v) {
          if (v === null || v === undefined) {
            body += '<td class="heat-cell" style="background:#fafafa;color:#ccc;">·</td>';
          } else {
            body += '<td class="heat-cell" style="background:' + _heatColor(v) + ';">' + (v > 0 ? '+' : '') + Number(v).toFixed(1) + '</td>';
          }
        });
        var ytd = row.ytd;
        if (ytd === null || ytd === undefined) {
          body += '<td class="heat-cell" style="background:#fafafa;color:#ccc;">·</td>';
        } else {
          body += '<td class="heat-cell" style="background:' + _heatColor(ytd / 2) + ';color:' + (ytd >= 0 ? '#1b5e3a' : '#8a1f1f') + ';">' + (ytd > 0 ? '+' : '') + Number(ytd).toFixed(1) + '</td>';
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
      var colors = ['#ebedf0', '#c9c0e3', '#9b8bc9', '#6b5ca5', '#4A3D7C'];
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
// ========== 收益概览：从后端拉取并渲染卡片 + 图表 ==========
    function formatPct(num) {
      if (num == null || isNaN(num)) return '--';
      const s = num >= 0 ? '+' + num.toFixed(2) : num.toFixed(2);
      return s + '%';
    }
    function formatUsd(num) {
      if (num == null || isNaN(num)) return '--';
      const s = num >= 0 ? '+$' + Number(num).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-$' + Math.abs(num).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return s;
    }
    function updateReturnsCards(cards) {
      if (!cards) return;
      const dataValuePrefix = { '1d': '1d', '1m': '1m', '1y': '1y', '1y_roll': '1y-roll', 'since': 'since' };
      Object.keys(dataValuePrefix).forEach(function (k) {
        const c = cards[k];
        const prefix = dataValuePrefix[k];
        const pctEl = document.querySelector('[data-value="' + prefix + '-pct"]');
        if (pctEl) {
          // 五张收益卡始终表示本策略的 TWR，不受比较基准切换影响。
          var pct = c && c.pct;
          pctEl.textContent = formatPct(pct);
          pctEl.style.color = (pct != null && pct < 0) ? '#D64545' : '#2d2a3e';
        }
      });
    }
    function buildReturnsChart(period) {
      try {
        var ph = document.getElementById('chartReturnsPlaceholder');
        if (typeof Chart === 'undefined') { if (ph) ph.style.display = 'flex'; return; }
        var chartKey = period === '1y-roll' ? '1y_roll' : period;
        var data = returnsOverview && returnsOverview.chart && returnsOverview.chart[chartKey]
          ? returnsOverview.chart[chartKey] : { labels: [], my: [], bench: [], qqq: [], dca: [], buy_markers: [] };
        var ctx = document.getElementById('chartReturns');
        if (!ctx) { if (ph) ph.style.display = 'flex'; return; }
        if (chartReturns) chartReturns.destroy();
        var hasChartData = (data.labels && data.labels.length) > 0;
        if (ph) ph.style.display = hasChartData ? 'none' : 'flex';

        // DCA 说明文字
        var dcaNote = document.getElementById('dcaExplainNote');
        var mode = chartCompareMode || 'bench';
        if (dcaNote) dcaNote.classList.toggle('hidden', mode !== 'dca' && mode !== 'all');

        var datasets = [
          { label: 'Portfolio (TWR)', data: data.my || [], borderColor: '#4A3D7C', backgroundColor: 'rgba(74,61,124,0.06)', fill: true, tension: 0.3, borderWidth: 2, pointRadius: 0 },
        ];
        if (mode === 'bench' || mode === 'all') {
          datasets.push({ label: '60/25/15 基准（季度再平衡）', data: data.bench || [], borderColor: '#8A9199', backgroundColor: 'rgba(138,145,153,0.04)', fill: true, tension: 0.3, borderWidth: 1.5, pointRadius: 0 });
        }
        if (mode === 'qqq' || mode === 'all') {
          datasets.push({ label: 'QQQ 基准', data: data.qqq || [], borderColor: '#2563eb', backgroundColor: 'rgba(37,99,235,0.04)', fill: false, tension: 0.3, borderWidth: 1.5, pointRadius: 0 });
        }
        if (mode === 'dca' || mode === 'all') {
          datasets.push({ label: '同现金流定投 (MWRR)', data: data.dca || [], borderColor: '#BFA960', backgroundColor: 'rgba(191,169,96,0.04)', fill: false, tension: 0.3, borderWidth: 1.5, borderDash: [6, 3], pointRadius: 0 });
        }

        if (data.my_mwrr && data.my_mwrr.some(v => v != null)) {
          datasets.push({label:'全账户 MWRR',data:data.my_mwrr,borderColor:'#0f766e',pointRadius:0,borderWidth:1.5});
        }
        if (document.getElementById('accountTheory')?.checked && data.theory?.some(v => v != null)) {
          datasets.push({label:'GMAS 理论组合',data:data.theory,borderColor:'#be185d',pointRadius:0,borderWidth:1.5});
        }
        // 定投/投弹散点标记（叠加在 Portfolio 线上）
        var markers = data.buy_markers || [];
        if (markers.length > 0 && data.my) {
          var toundanLine = new Array(data.labels.length).fill(null);
          var dingtouLine = new Array(data.labels.length).fill(null);
          var toundanMeta = {}, dingtouMeta = {};
          markers.forEach(function(m) {
            var val = data.my[m.idx];
            if (val == null) return;
            if (m.type === '投弹') { toundanLine[m.idx] = val; toundanMeta[m.idx] = m; }
            else { dingtouLine[m.idx] = val; dingtouMeta[m.idx] = m; }
          });
          datasets.push({
            label: '投弹', data: toundanLine, borderColor: 'transparent', backgroundColor: '#dc2626',
            pointStyle: 'triangle', pointRadius: 6, pointHoverRadius: 8, showLine: false, order: 0, _meta: toundanMeta,
          });
          datasets.push({
            label: '定投', data: dingtouLine, borderColor: 'transparent', backgroundColor: '#4A3D7C',
            pointStyle: 'circle', pointRadius: 4, pointHoverRadius: 6, showLine: false, order: 0, _meta: dingtouMeta,
          });
        }

        chartReturns = new Chart(ctx, {
        type: 'line',
          data: { labels: data.labels || [], datasets: datasets },
        options: {
            responsive: true, maintainAspectRatio: false,
          interaction: { intersect: false, mode: 'index' },
          plugins: {
            legend: { position: 'top', labels: { color: '#2d2a3e', usePointStyle: true } },
            tooltip: {
                mode: 'index', intersect: false,
                filter: function(item) { return item.raw != null; },
              callbacks: {
                label: function (c) {
                    if (c.dataset._meta && c.dataset._meta[c.dataIndex]) {
                      var m = c.dataset._meta[c.dataIndex];
                      return m.type + ' ' + m.symbol + ' ' + _m('$' + m.price_shares);
                    }
                    return c.dataset.label + ': ' + (c.parsed.y != null ? c.parsed.y : '--') + '%';
                  }
              }
            }
          },
          scales: {
              x: { grid: { display: false }, ticks: { color: '#8A9199', maxTicksLimit: 10 } },
            y: { grid: { color: 'rgba(138,145,153,0.15)' }, ticks: { color: '#8A9199' }, beginAtZero: true }
          }
        }
      });
      } catch (err) {}
    }
    function setReturnsCardsNoData() {
      var prefixes = ['1d', '1m', '1y', '1y-roll', 'since'];
      prefixes.forEach(function (p) {
        var pctEl = document.querySelector('[data-value="' + p + '-pct"]');
        if (pctEl) pctEl.textContent = '暂无数据';
      });
    }
    function periodToRiskKey(p) { return p === '1y-roll' ? '1y_roll' : (p || '1y'); }

    // ===== Drawdown 图表 =====
    var chartDrawdown = null;
    function buildDrawdownChart(risk) {
      var ph = document.getElementById('chartDrawdownPlaceholder');
      var ctx = document.getElementById('chartDrawdown');
      if (!ctx || typeof Chart === 'undefined') { if (ph) ph.style.display = 'flex'; return; }
      if (chartDrawdown) chartDrawdown.destroy();
      var ds = risk && risk.drawdown_series;
      var bds = risk && risk.bench_drawdown_series;
      var hasData = ds && ds.labels && ds.labels.length > 0;
      if (ph) ph.style.display = hasData ? 'none' : 'flex';
      if (!hasData) return;
      var datasets = [{ label: '组合回撤 %', data: ds.values, borderColor: '#D64545', backgroundColor: 'rgba(214,69,69,0.12)', fill: true, tension: 0.2, borderWidth: 1.5, pointRadius: 0, order: 1 }];
      var hasBench = bds && bds.values && bds.values.length === ds.values.length && bds.values.some(function(v) { return v != null; });
      if (hasBench) {
        datasets.push({ label: '混合基准回撤 %', data: bds.values, borderColor: '#8A9199', backgroundColor: 'transparent', fill: false, tension: 0.2, borderWidth: 1.5, borderDash: [5, 4], pointRadius: 0, order: 0 });
      }
      var chartKey = currentPeriod === '1y-roll' ? '1y_roll' : currentPeriod;
      var chartData = returnsOverview && returnsOverview.chart && returnsOverview.chart[chartKey];
      var seriesKey = chartCompareMode === 'qqq' ? 'qqq' : (chartCompareMode === 'dca' ? 'dca' : null);
      if (seriesKey && chartData && Array.isArray(chartData[seriesKey])) {
        var peak = 100;
        // Legacy static series omitted the anchor. M4 already carries it.
        var comparisonValues = [0].concat(chartData[seriesKey]);
        if (chartData[seriesKey].length !== ds.labels.length - 1) comparisonValues = chartData[seriesKey];
        var values = comparisonValues.slice(0, ds.labels.length).map(function(v) {
          if (v == null) return null;
          peak = Math.max(peak, 100+v);
          return Math.round(((100+v)/peak-1)*10000)/100;
        });
        datasets = [datasets[0], { label: chartCompareMode === 'qqq' ? 'QQQ 基准回撤 %' : 'DCA 回撤 %', data: values, borderColor: chartCompareMode === 'qqq' ? '#2563eb' : '#BFA960', backgroundColor: 'transparent', fill: false, tension: 0.2, borderWidth: 1.5, borderDash: [5, 4], pointRadius: 0, order: 0 }];
      }
      if (chartCompareMode === 'all' && chartData) {
        function drawdown(values) {
          var peak = 100;
          function withAnchor(values) {
            if (!values || values.length !== ds.labels.length - 1) return values || [];
            return [0].concat(values || []).slice(0, ds.labels.length);
          }
          return withAnchor(values).map(function(v) { if(v==null) return null; peak = Math.max(peak,100+v); return Math.round(((100+v)/peak-1)*10000)/100; });
        }
        datasets.push(
          { label: 'QQQ 基准回撤 %', data: drawdown(chartData.qqq), borderColor: '#2563eb', backgroundColor: 'transparent', fill: false, tension: 0.2, borderWidth: 1.5, borderDash: [5, 4], pointRadius: 0 },
          { label: 'DCA 回撤 %', data: drawdown(chartData.dca), borderColor: '#BFA960', backgroundColor: 'transparent', fill: false, tension: 0.2, borderWidth: 1.5, borderDash: [2, 3], pointRadius: 0 }
        );
      }
      chartDrawdown = new Chart(ctx, {
        type: 'line',
        data: { labels: ds.labels, datasets: datasets },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { intersect: false, mode: 'index' },
          plugins: {
            legend: { display: hasBench, position: 'top', align: 'end', labels: { boxWidth: 16, color: '#8A9199', font: { size: 11 }, usePointStyle: true } },
            tooltip: { callbacks: { label: function(c) { return c.dataset.label + '：' + c.parsed.y + '%'; } } }
          },
          scales: {
            x: { grid: { display: false }, ticks: { color: '#8A9199', maxTicksLimit: 8 } },
            y: { grid: { color: 'rgba(214,69,69,0.1)' }, ticks: { color: '#8A9199' }, max: 0 }
          }
        }
      });
    }
    function renderTop3Drawdowns(top3) {
      var el = document.getElementById('top3DrawdownList');
      if (!el) return;
      if (!top3 || !top3.length) { el.innerHTML = '<p class="text-sm col-span-full" style="color:var(--benchmark-gray);">该时段内无明显回撤</p>'; return; }
      el.innerHTML = top3.map(function(d, i) {
        var recStr = d.recovery_date ? d.recovery_date : '<span style="color:var(--down-red);">未恢复</span>';
        var recDays = d.recovery_days != null ? d.recovery_days + '天' : '—';
        return '<div class="rounded-xl p-4 priority-high" style="background:#fff;box-shadow:0 2px 12px rgba(214,69,69,0.08);">'
          + '<div class="text-sm font-medium" style="color:var(--down-red);">#' + (i+1) + '  ' + d.drawdown_pct + '%</div>'
          + '<div class="text-xs mt-1" style="color:var(--benchmark-gray);">峰值 → 谷底：' + (d.peak_date||'') + ' → ' + (d.trough_date||'') + '</div>'
          + '<div class="text-xs" style="color:var(--benchmark-gray);">Duration：' + (d.duration_days != null ? d.duration_days+'天' : '—') + '</div>'
          + '<div class="text-xs" style="color:var(--benchmark-gray);">Recovery：' + recDays + '（' + recStr + '）</div>'
          + '</div>';
      }).join('');
    }

    // ===== 收益率对比行 =====
    /** 与后端 RISK_FREE_RATE_FALLBACK×100 大致同步 — 占位用；请以接口 risk_free_rate_pct 为准 */
    var DEFAULT_RISK_FREE_PCT_FALLBACK = 3.73;

    /** 与后端 risk_free_rate_pct 对齐的无风险利率展示（% 数字不含百分号后缀） */
    function formatRiskFreePctLabel(rfPct) {
      var n = (rfPct != null && rfPct !== '' && !isNaN(Number(rfPct))) ? Number(rfPct) : DEFAULT_RISK_FREE_PCT_FALLBACK;
      return (Math.round(n * 100) / 100).toString();
    }

    function updateMwrrCompare(cards, periodKey) {
      var c = cards && cards[periodKey];
      var twrEl = document.getElementById('mwrrTwrValue');
      var mwrrEl = document.getElementById('mwrrMwrrValue');
      if (twrEl) {
        twrEl.textContent = (c && c.pct != null) ? formatPct(c.pct) : '--';
        twrEl.style.color = (c && c.pct != null && c.pct < 0) ? '#D64545' : '#2d2a3e';
      }
      if (mwrrEl) {
        mwrrEl.textContent = (c && c.mwr_pct != null) ? formatPct(c.mwr_pct) : '--';
        mwrrEl.style.color = (c && c.mwr_pct != null && c.mwr_pct < 0) ? '#D64545' : 'var(--benchmark-gray)';
      }
    }

    function selectedRiskMetrics(risk, periodKey, rfPct) {
      if (!risk) return Object.assign({}, risk || {}, { benchmark_label: '60/25/15 基准' });
      var chartKey = periodKey === '1y_roll' ? '1y_roll' : periodKey;
      var chart = returnsOverview && returnsOverview.chart && returnsOverview.chart[chartKey];
      var bench = chart && chart[chartCompareMode], portfolio = chart && chart.my;
      if (!bench || !portfolio || bench.length !== portfolio.length || !bench.length) return risk;
      if (bench.some(v=>v==null) || portfolio.some(v=>v<=-100)) {
        return Object.assign({},risk,{benchmark_label:'DCA',bench_max_drawdown_pct:null,
          bench_sharpe_ratio:null,bench_sortino_ratio:null,beta:null,alpha_pct:null});
      }
      var peak = -Infinity, maxDd = 0, returns = [], portReturns = [];
      bench.forEach(function(v, i) {
        var level = 1 + Number(v) / 100; peak = Math.max(peak, level); maxDd = Math.max(maxDd, 1 - level / peak);
        if (i) { returns.push((1 + Number(v) / 100) / (1 + Number(bench[i - 1]) / 100) - 1); portReturns.push((1 + Number(portfolio[i]) / 100) / (1 + Number(portfolio[i - 1]) / 100) - 1); }
      });
      var n = returns.length, dailyRf = Math.pow(1 + Number(rfPct || 0) / 100, 1 / 252) - 1;
      function mean(a) { return a.reduce(function(s, x) { return s + x; }, 0) / a.length; }
      function std(a, m) { return Math.sqrt(a.reduce(function(s, x) { return s + Math.pow(x - m, 2); }, 0) / Math.max(1, a.length - 1)); }
      var mb = n ? mean(returns) : 0, mp = n ? mean(portReturns) : 0, sb = n > 1 ? std(returns, mb) : 0;
      var downside = returns.filter(function(x) { return x < dailyRf; }).map(function(x) { return x - dailyRf; });
      var downStd = n ? Math.sqrt(downside.reduce((a,x)=>a+x*x,0)/n) : 0;
      var cov = n ? returns.reduce(function(s, x, i) { return s + (portReturns[i] - mp) * (x - mb); }, 0) / n : 0;
      var variance = n ? returns.reduce(function(s, x) { return s + Math.pow(x - mb, 2); }, 0) / n : 0;
      var label = chartCompareMode === 'qqq' ? 'QQQ 基准' : chartCompareMode === 'bench' ? '60/25/15 基准' : 'DCA';
      var horizonRf = 100 * (Math.pow(1+dailyRf,n)-1);
      var beta = variance>1e-18 ? Math.round(cov / variance * 100) / 100 : null;
      return Object.assign({}, risk, {
        benchmark_label: label,
        bench_max_drawdown_pct: Math.round(maxDd * 1000) / 10,
        bench_sharpe_ratio: sb && rfPct!=null ? Math.round(Math.sqrt(252) * (mb - dailyRf) / sb * 100) / 100 : null,
        bench_sortino_ratio: downStd && rfPct!=null ? Math.round(Math.sqrt(252) * (mb - dailyRf) / downStd * 100) / 100 : null,
        beta: beta,
        alpha_pct: beta==null || rfPct==null ? null : Math.round((portfolio.at(-1)-horizonRf-beta*(bench.at(-1)-horizonRf))*100)/100,
      });
    }

    function updateRiskMetricsTexts(risk, rfPct) {
      var elDD = document.getElementById('riskMaxDrawdown');
      var elSharpe = document.getElementById('riskSharpe');
      var elSharpeNote = document.getElementById('riskSharpeNote');
      var elSortino = document.getElementById('riskSortino');
      var elSortinoBench = document.getElementById('riskSortinoBench');
      var elAlpha = document.getElementById('riskAlpha');
      var elBeta = document.getElementById('riskBeta');
      var elDDCompare = document.getElementById('riskDDCompare');
      var elAlphaNote = document.getElementById('riskAlphaNote');
      var elBetaNote = document.getElementById('riskBetaNote');
      var rfLbl = formatRiskFreePctLabel(rfPct);

      if (elDD) elDD.textContent = (risk && risk.max_drawdown_pct != null) ? '−' + risk.max_drawdown_pct + '%' : '--';
      if (elDDCompare) {
        if (risk && risk.bench_max_drawdown_pct != null) {
          elDDCompare.textContent = '同期' + (risk.benchmark_label || '基准') + '回撤 −' + risk.bench_max_drawdown_pct + '%';
        } else { elDDCompare.textContent = '--'; }
      }

      if (elSharpe) elSharpe.textContent = (risk && risk.sharpe_ratio != null) ? risk.sharpe_ratio : '--';
      if (elSharpeNote) {
        var benchSharpeStr = (risk && risk.bench_sharpe_ratio != null) ? String(risk.bench_sharpe_ratio) : '—';
        if (risk && risk.sharpe_ratio != null) {
          var s = Number(risk.sharpe_ratio);
          var label = s >= 1 ? '优秀' : s >= 0.5 ? '良好' : s >= 0 ? '一般' : '偏弱';
          elSharpeNote.textContent = label + ' · 同期' + (risk.benchmark_label || '基准') + '夏普 ' + benchSharpeStr;
        } else { elSharpeNote.textContent = '同期' + (risk && risk.benchmark_label || '基准') + '夏普 ' + benchSharpeStr; }
      }

      if (elSortino) elSortino.textContent = (risk && risk.sortino_ratio != null) ? String(risk.sortino_ratio) : '--';
      if (elSortinoBench) {
        if (risk && risk.bench_sortino_ratio != null) {
          elSortinoBench.textContent = '同期' + (risk.benchmark_label || '基准') + ' ' + risk.bench_sortino_ratio;
        } else { elSortinoBench.textContent = '同期' + (risk && risk.benchmark_label || '基准') + ' —'; }
      }

      if (elAlpha) {
        if (risk && risk.alpha_pct != null) {
          elAlpha.textContent = (risk.alpha_pct >= 0 ? '+' : '') + risk.alpha_pct + '%';
          elAlpha.style.color = risk.alpha_pct >= 0 ? '#0d9488' : '#dc2626';
        } else { elAlpha.textContent = '--'; elAlpha.style.color = '#2d2a3e'; }
      }
      if (elAlphaNote) {
        if (risk && risk.alpha_pct != null) {
          elAlphaNote.textContent = (risk.alpha_pct > 0 ? '优于 CAPM 预期' : risk.alpha_pct < 0 ? '劣于 CAPM 预期' : '符合 CAPM 预期')
            + ' · 相对' + (risk.benchmark_label || '基准') + ' · 无风险 ' + rfLbl + '%';
        } else { elAlphaNote.textContent = 'CAPM · 数据不足'; }
      }

      if (elBeta) elBeta.textContent = (risk && risk.beta != null) ? risk.beta : '--';
      if (elBetaNote) {
        var calStr = (risk && risk.calmar_ratio != null) ? String(risk.calmar_ratio) : '—';
        if (risk && risk.beta != null) {
          var b = risk.beta;
          var bLabel = b > 1.2 ? '高波动' : b >= 0.8 ? '同步市场' : b >= 0 ? '低波动' : '反向';
          elBetaNote.textContent = bLabel + '，Calmar ' + calStr;
        } else {
          elBetaNote.textContent = '—，Calmar ' + calStr;
        }
      }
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
    /** 首屏先铺文字，下一帧再跑 Chart.js，避免阻塞 LCP/可交互时间 */
    function scheduleReturnsChartWork(fn) {
      if (typeof requestAnimationFrame !== 'undefined') {
        requestAnimationFrame(function() { requestAnimationFrame(fn); });
      } else { setTimeout(fn, 0); }
    }
    function reliableReturns(data) {
      if (data?.status !== 'ready' || data.reason) return false;
      return ['since','1d','1m','3m','1y','1y_roll'].every(key => {
        const card = data.cards?.[key];
        const series = data.chart?.[key]?.my;
        const dates = data.chart?.[key]?.dates;
        return Number.isFinite(card?.pct) && (card.mwr_pct == null || Number.isFinite(card.mwr_pct))
          && Array.isArray(series) && series.length >= 2 && series[0] === 0
          && Array.isArray(dates) && dates.length === series.length
          && dates[dates.length-1] === data.data_as_of
          && dates.every((d,i) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
            && (!i || d > dates[i-1] || (i === 1 && d === dates[0])))
          && series.every(v => Number.isFinite(v) && v >= -100)
          && Math.abs(series[series.length-1] - card.pct) < 0.005;
      });
    }

    let accountRequest = 0;
    async function loadReturnsOverview() {
      const token = ++accountRequest;
      if (!document.getElementById('accountEra')) {
        document.getElementById('returnsCards').insertAdjacentHTML('beforebegin', `
          <div class="mb-4 text-sm flex flex-wrap gap-3 items-center">
            <label>全账户收益
              <select id="accountEra" class="border rounded-lg px-3 py-2">
                <option value="all">全部</option><option value="v131">v1.3.1 时期</option>
                <option value="gmas">v2.0 GMAS 时期</option>
              </select>
            </label>
            <label><input type="checkbox" id="accountTheory"> GMAS 理论组合</label>
            <span id="accountStatus" role="status" class="text-xs text-gray-500"></span>
          </div>`);
        document.getElementById('accountEra').onchange = loadReturnsOverview;
        document.getElementById('accountTheory').onchange = () => buildReturnsChart(currentPeriod);
      }
      const era = document.getElementById('accountEra').value;
      const status = document.getElementById('accountStatus');
      const section = document.getElementById('section-returns');
      section.classList.add('returns-pending');
      ++monthlyRequest;
      status.textContent = '正在读取…';
      const data = await apiGet('/api/returns-overview' + (era==='all' ? '' : '?era='+era));
      if (accountRequest !== token) return;
      if (!reliableReturns(data)) {
        returnsOverview = null;
        window.__monthlyReturnsData = null;
        document.getElementById('accountTheory').disabled = true;
        status.textContent = era==='gmas' && data?.not_started===true && data.boundary ?
          'GMAS 实盘尚未开始 · 预计启用日期 '+data.boundary : '数据待核实 · 暂不展示本期收益。';
        return;
      }
      section.classList.remove('returns-pending');
      returnsOverview = data;
      status.textContent = (data?.boundary ? '分界日 '+data.boundary+' · ' : '') +
        (data?.cards?.since ? (data.since_date || '')+' 至 '+data.data_as_of+' · 无风险利率 '+(era==='gmas'?'IRX':'DGS1')+' · 日末现金流 · MWRR 为区间收益（未年化） · 旧证券 TWR '+formatPct(data.legacy_security) :
          (data?.reason ? '缺少有效估值或期初资金' : '本时期暂无有效数据'));
      document.getElementById('accountTheory').disabled = !data?.chart?.since?.theory?.some(v=>v!=null);
      renderMonthlyHeatmap(null);
      window.__monthlyReturnsData = null;
      loadMonthlyReturns(era);

      var rk = periodToRiskKey(currentPeriod);
      updateReturnsCards(data.cards || {});
      updateRiskMetricsTexts(selectedRiskMetrics(data.risk_metrics ? data.risk_metrics[rk] : null, rk, data.risk_free_rate_pct), data.risk_free_rate_pct);
      updateMwrrCompare(data.cards, rk);
      var hAsOf = document.getElementById('historyDataAsOf');
      if (hAsOf) {
        hAsOf.textContent = '行情基准日：' + (data.data_as_of || '--');
      }
      updateGlobalStatusBar({ priceFetchedAt: data.price_fetched_at, dataAsOf: data.data_as_of });
      updateAthBadge(data);

      scheduleReturnsChartWork(function() {
        if (accountRequest !== token) return;
        buildReturnsChart(currentPeriod);
        updateRiskMetricsCharts(data.risk_metrics ? data.risk_metrics[rk] : null);
        renderStrategyDriver(data.strategy_driver);
      });
    }

    // 判断最新累计收益率是否为历史新高（since 期累计 TWR 序列的最大值 == 最新值）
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

    // 俏皮祝贺文案（简短适配移动端，每次随机挑一条）
    var __ATH_MESSAGES = [
      '新高冲破云霄 ٩(•̀ᴗ•́)و',
      '新高达成 (＊°▽°＊) 复利狂飙',
      'ATH 新高！(๑>◡<๑) 定投有回报',
      '新高登顶 ✧ 天府号就位',
      '再创新高 (•̀ㅁ•́ฅ) 稳住节奏'
    ];
    function pickAthMessage() {
      return __ATH_MESSAGES[Math.floor(Math.random() * __ATH_MESSAGES.length)];
    }

    function updateAthBadge(data) {
      var el = document.getElementById('returnsAthBadge');
      if (!el) return;
      if (!isAllTimeHigh(data)) { el.style.display = 'none'; el.innerHTML = ''; return; }
      // 横幅与「发布以来」卡片共用正式的累计 TWR；曲线末点可能因起点对齐而略有不同。
      var sincePct = data && data.cards && data.cards.since && data.cards.since.pct;
      if (sincePct == null || isNaN(sincePct)) { el.style.display = 'none'; el.innerHTML = ''; return; }
      var pctTxt = (sincePct >= 0 ? '+' : '') + Number(sincePct).toFixed(2) + '%';
      var msg = pickAthMessage();
      el.innerHTML = '<span class="ath-spark">✦</span>'
        + '<span>历史新高 ' + pctTxt + '</span>'
        + '<span class="ath-kaomoji">·</span>'
        + '<span>' + msg + '</span>';
      el.style.display = 'inline-flex';
      el.title = '累计 TWR 创 Since Inception 以来新高';
    }

    // ===== 策略驱动力饼图（PnL 贡献法）=====
    var _driverData = null;
    var _driverActiveKey = null;

    function _fmtPnl(v) { if (window.__sensitiveHidden) return '***'; return (v >= 0 ? '+$' : '−$') + Math.abs(v).toFixed(2); }
    function _fmtPct(v) { return (v >= 0 ? '+' : '') + v + '%'; }

    function renderStrategyDriver(sd) {
      var labelsEl = document.getElementById('driverLabels');
      var ctx = document.getElementById('chartStrategyDriver');
      var detailPanel = document.getElementById('driverDetailPanel');
      if (detailPanel) { detailPanel.classList.add('hidden'); detailPanel.innerHTML = ''; }
      _driverData = sd;
      _driverActiveKey = null;
      if (chartStrategyDriver) { chartStrategyDriver.destroy(); chartStrategyDriver = null; }
      const heading = document.querySelector('#strategyDriverBlock h3');
      if (heading) heading.textContent = '时期盈亏归因';
      const note = document.querySelector('#strategyDriverBlock p');
      if (note) note.textContent = '各类盈亏占各类盈亏绝对值之和的比例。留仓按期初估值，卖出按持仓比例分摊，佣金计入成交类型。';
      if (!sd || !ctx || typeof Chart === 'undefined') {
        if (labelsEl) labelsEl.innerHTML = '<p class="text-xs" style="color:var(--benchmark-gray);">暂无数据</p>';
        return;
      }
      if (chartStrategyDriver) chartStrategyDriver.destroy();

      var chartLabels = ['月投（压舱石）', '投弹（加速器）', '现金管理（BOXX）'];
      var chartVals = [Math.abs(sd.dingtou_pct || 0), Math.abs(sd.toundan_pct || 0), Math.abs(sd.cash_pct || 0)];
      var chartColors = ['#4A3D7C', '#BFA960', '#2d8a5e'];
      if (sd.other_pct && Math.abs(sd.other_pct) >= 0.01) {
        chartLabels.push('其他/差异');
        chartVals.push(Math.abs(sd.other_pct));
        chartColors.push('#8A9199');
      }
      if (sd.rebalance_pct) {
        chartLabels.push('再平衡');
        chartVals.push(Math.abs(sd.rebalance_pct));
        chartColors.push('#2563eb');
      }
      var total = chartVals.reduce(function(a, b) { return a + b; }, 0) || 1;

      chartStrategyDriver = new Chart(ctx, {
        type: 'doughnut',
        data: {
          labels: chartLabels,
          datasets: [{ data: chartVals, backgroundColor: chartColors, borderWidth: 0 }]
        },
        options: {
          responsive: true, maintainAspectRatio: true,
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: function(c) { return c.label + ': ' + c.raw.toFixed(2) + '%'; } } } }
        }
      });

      if (labelsEl) {
        var items = [
          {key: 'dingtou', name: '月投（系统压舱石）', val: sd.dingtou_pct, pnl: sd.dingtou_total_pnl, color: '#4A3D7C', clickable: true},
          {key: 'toundan', name: '投弹（利润加速器）', val: sd.toundan_pct, pnl: sd.toundan_total_pnl, color: '#BFA960', clickable: true},
          {key: 'cash', name: '现金管理（BOXX）', val: sd.cash_pct, pnl: sd.cash_total_pnl, color: '#2d8a5e', clickable: true},
        ];
        if (sd.other_pct && Math.abs(sd.other_pct) >= 0.01) {
          items.push({key: 'other', name: '其他/差异', val: sd.other_pct, pnl: null, color: '#8A9199', clickable: false});
        }
        if (sd.rebalance_pct) items.push({key:'rebalance',name:'再平衡',val:sd.rebalance_pct,color:'#2563eb'});
        items.forEach(it=>it.clickable=false);
        var cols = items.length <= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-4';
        labelsEl.innerHTML = '<div class="grid grid-cols-1 '+cols+' gap-3">' + items.map(function(it) {
          var vc = it.val >= 0 ? '#0d9488' : '#dc2626';
          var sub = (it.clickable && !window.__isCloudMode) ? '点击查看详情' : (it.key === 'other' ? '含佣金、口径差异等' : '');
          return '<div class="rounded-lg p-3 transition' + (it.clickable ? ' cursor-pointer hover:shadow-md' : '') + '" style="background:var(--light-purple-bg);border:2px solid transparent;" data-driver-key="'+it.key+'"' + (it.clickable ? ' onclick="window.__toggleDriverDetail(\''+it.key+'\')"' : '') + '>'
            + '<div class="flex items-center gap-2"><div style="width:10px;height:10px;border-radius:50%;background:'+it.color+';"></div><span class="text-xs" style="color:var(--benchmark-gray);">'+it.name+'</span></div>'
            + '<div class="text-lg font-bold mt-1" style="color:'+vc+';">'+_fmtPct(it.val)+'</div>'
            + '<div class="text-xs" style="color:var(--benchmark-gray);">'+sub+'</div>'
            + '</div>';
        }).join('') + '</div>';
      }
    }

    function _renderTradeTable(rows, totalPnl, pctVal, borderColor, title) {
      var html = '<div class="rounded-lg p-4" style="background:var(--light-purple-bg);border-left:3px solid '+borderColor+';">'
        + '<h4 class="text-sm font-semibold mb-2" style="color:#2d2a3e;">'+title+'</h4>'
        + '<p class="text-xs mb-2" style="color:var(--benchmark-gray);">公式：交易盈亏合计 / 组合总市值 = 贡献%</p>';
      if (rows.length) {
        html += '<div style="overflow-x:auto;"><table class="w-full text-xs"><thead><tr style="border-bottom:1px solid rgba(138,145,153,0.2);">'
          + '<th class="py-1 text-left" style="color:var(--benchmark-gray);">标的</th>'
          + '<th class="py-1 text-left" style="color:var(--benchmark-gray);">日期</th>'
          + '<th class="py-1 text-right" style="color:var(--benchmark-gray);">买入价</th>'
          + '<th class="py-1 text-right" style="color:var(--benchmark-gray);">现价</th>'
          + '<th class="py-1 text-right" style="color:var(--benchmark-gray);">股数</th>'
          + '<th class="py-1 text-right" style="color:var(--benchmark-gray);">盈亏</th>'
          + '<th class="py-1 text-right" style="color:var(--benchmark-gray);">收益率</th>'
          + '</tr></thead><tbody>';
        rows.forEach(function(r) {
          var pc = r.pnl >= 0 ? '#0d9488' : '#dc2626';
          html += '<tr style="border-bottom:1px solid rgba(138,145,153,0.1);">'
            + '<td class="py-1 font-medium">'+r.symbol+'</td>'
            + '<td class="py-1">'+r.date+'</td>'
            + '<td class="py-1 text-right">'+_m('$'+r.buy_price.toFixed(2))+'</td>'
            + '<td class="py-1 text-right">'+_m('$'+r.current_price.toFixed(2))+'</td>'
            + '<td class="py-1 text-right">'+_m(r.shares)+'</td>'
            + '<td class="py-1 text-right font-medium" style="color:'+pc+';">'+_fmtPnl(r.pnl)+'</td>'
            + '<td class="py-1 text-right" style="color:'+pc+';">'+_fmtPct(r.return_pct)+'</td>'
            + '</tr>';
        });
        html += '</tbody></table></div>';
        var tc = totalPnl >= 0 ? '#0d9488' : '#dc2626';
        var sd = _driverData;
        html += '<div class="flex justify-between items-center mt-2 pt-2" style="border-top:1px solid rgba(138,145,153,0.2);">'
          + '<span class="text-xs" style="color:var(--benchmark-gray);">盈亏合计 '+_fmtPnl(totalPnl)+' / 总市值 '+_m('$'+(sd.v_end||0).toFixed(0))+'</span>'
          + '<span class="text-sm font-bold" style="color:'+tc+';">= '+_fmtPct(pctVal)+'</span>'
          + '</div>';
      } else {
        html += '<p class="text-xs" style="color:var(--benchmark-gray);">暂无交易记录</p>';
      }
      html += '</div>';
      return html;
    }

    function _renderCashTable(rows, totalPnl, pctVal) {
      var sd = _driverData;
      var html = '<div class="rounded-lg p-4" style="background:var(--light-purple-bg);border-left:3px solid #2d8a5e;">'
        + '<h4 class="text-sm font-semibold mb-2" style="color:#2d2a3e;">现金管理盈亏贡献详情</h4>'
        + '<p class="text-xs mb-2" style="color:var(--benchmark-gray);">公式：（已实现 + 未实现）盈亏合计 / 组合总市值 = 贡献%</p>';
      if (rows.length) {
        html += '<div style="overflow-x:auto;"><table class="w-full text-xs"><thead><tr style="border-bottom:1px solid rgba(138,145,153,0.2);">'
          + '<th class="py-1 text-left" style="color:var(--benchmark-gray);">标的</th>'
          + '<th class="py-1 text-left" style="color:var(--benchmark-gray);">日期</th>'
          + '<th class="py-1 text-right" style="color:var(--benchmark-gray);">买入价</th>'
          + '<th class="py-1 text-right" style="color:var(--benchmark-gray);">卖出/现价</th>'
          + '<th class="py-1 text-right" style="color:var(--benchmark-gray);">股数</th>'
          + '<th class="py-1 text-right" style="color:var(--benchmark-gray);">盈亏</th>'
          + '<th class="py-1 text-center" style="color:var(--benchmark-gray);">状态</th>'
          + '</tr></thead><tbody>';
        rows.forEach(function(r) {
          var pc = r.pnl >= 0 ? '#0d9488' : '#dc2626';
          var st = r.status || '持有中';
          var stColor = st === '已卖出' ? 'var(--benchmark-gray)' : '#4A3D7C';
          html += '<tr style="border-bottom:1px solid rgba(138,145,153,0.1);">'
            + '<td class="py-1 font-medium">'+r.symbol+'</td>'
            + '<td class="py-1">'+r.date+'</td>'
            + '<td class="py-1 text-right">'+_m('$'+r.buy_price.toFixed(2))+'</td>'
            + '<td class="py-1 text-right">'+_m('$'+r.current_price.toFixed(2))+'</td>'
            + '<td class="py-1 text-right">'+_m(r.shares)+'</td>'
            + '<td class="py-1 text-right font-medium" style="color:'+pc+';">'+_fmtPnl(r.pnl)+'</td>'
            + '<td class="py-1 text-center" style="color:'+stColor+';font-size:10px;">'+st+'</td>'
            + '</tr>';
        });
        html += '</tbody></table></div>';
        var tc = totalPnl >= 0 ? '#0d9488' : '#dc2626';
        html += '<div class="flex justify-between items-center mt-2 pt-2" style="border-top:1px solid rgba(138,145,153,0.2);">'
          + '<span class="text-xs" style="color:var(--benchmark-gray);">盈亏合计 '+_fmtPnl(totalPnl)+' / 总市值 '+_m('$'+(sd.v_end||0).toFixed(0))+'</span>'
          + '<span class="text-sm font-bold" style="color:'+tc+';">= '+_fmtPct(pctVal)+'</span>'
          + '</div>';
      } else {
        html += '<p class="text-xs" style="color:var(--benchmark-gray);">暂无现金管理交易记录</p>';
      }
      html += '</div>';
      return html;
    }

    function _renderDriverDetail(key) {
      var panel = document.getElementById('driverDetailPanel');
      if (!panel || !_driverData) return;
      var sd = _driverData;
      var html = '';
      if (key === 'dingtou') {
        html = _renderTradeTable(sd.dingtou_details || [], sd.dingtou_total_pnl, sd.dingtou_pct, '#4A3D7C', '月投盈亏贡献详情');
      }
      if (key === 'toundan') {
        html = _renderTradeTable(sd.toundan_details || [], sd.toundan_total_pnl, sd.toundan_pct, '#BFA960', '投弹盈亏贡献详情');
      }
      if (key === 'cash') {
        html = _renderCashTable(sd.cash_details || [], sd.cash_total_pnl, sd.cash_pct);
      }
      panel.innerHTML = html;
      panel.classList.remove('hidden');
    }

    window.__toggleDriverDetail = function(key) {
      if (key === 'other') return;
      var panel = document.getElementById('driverDetailPanel');
      document.querySelectorAll('[data-driver-key]').forEach(function(el) {
        el.style.borderColor = el.dataset.driverKey === key && _driverActiveKey !== key ? 'var(--deep-purple)' : 'transparent';
      });
      if (_driverActiveKey === key) {
        _driverActiveKey = null;
        if (panel) { panel.classList.add('hidden'); panel.innerHTML = ''; }
        return;
      }
      _driverActiveKey = key;
      _renderDriverDetail(key);
    };

    // ========== 收益卡片与周期按钮联动 ==========
    function setPeriod(p) {
      currentPeriod = p;
      document.querySelectorAll('.returns-card').forEach(function (el) {
        el.classList.remove('card-highlight');
        if (el.dataset.period === p) el.classList.add('card-highlight');
      });
      document.querySelectorAll('.period-btn').forEach(function (el) {
        el.classList.remove('active');
        if (el.dataset.period === p) el.classList.add('active');
      });
      buildReturnsChart(p);
      var rk = periodToRiskKey(p);
      updateRiskMetrics(returnsOverview && returnsOverview.risk_metrics ? returnsOverview.risk_metrics[rk] : null, returnsOverview && returnsOverview.risk_free_rate_pct);
      updateMwrrCompare(returnsOverview && returnsOverview.cards, rk);
    }

// --- tab: allocation ---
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

// --- tab: history ---
// ========== 交易历史：出入金与交易（数据由 loadFundRecords / loadTrades 拉取）==========
    let ledgerBoundary = '', summaryPeriod = 'all', summaryGeneration = 0, ledgerGeneration = 0;
    const ledgerEvents = new Map();
    const ledgerReasons = {initial_transition:'首次切换', gear_change:'换挡', drift:'漂移越界', cash_fill:'入金填坑'};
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
      const status = {partial:'部分成交',completed:'已完成',skipped:'跳过',deferred:'延期',exception:'异常'};
      const matched = event && (!row.signal_month || event.month === row.signal_month);
      return '<div class="text-xs mt-1" style="overflow-wrap:anywhere;max-width:16rem">' +
        '批次 ' + gmText(_m(row.batch_id || '未关联')) + ' · 月末 ' + gmText(row.signal_month || event?.month) +
        ' · ' + gmText(ledgerReasons[row.rebalance_reason] || '原因未知') + ' · 执行 ' + gmText(row.date) +
        ' · 批次状态 ' + (matched && status[event.state] || '未知') + '</div>';
    }
    document.addEventListener('change', function(e) {
      if (e.target.id !== 'tradeEra') return;
      renderFundTable();
      renderTradesTable();
      renderTradeCalendar(trades.filter(inLedgerEra));
      loadTradeSummary();
    });
    let fundFailed=false, tradesFailed=false;
    function renderFundTable() {
      const tbody = document.getElementById('fundTableBody');
      if (!tbody) return;
      if (fundFailed) {
        tbody.innerHTML='<tr><td colspan="4">数据待核实</td></tr>';
        return;
      }
      const withIndex = fundRecords.map(function (r, i) { return Object.assign({}, r, { _i: i }); });
      const sorted = sortByDateDesc(withIndex.filter(inLedgerEra), 'date');
      if (!sorted.length) {
        tbody.innerHTML = '<tr><td colspan="4" class="p-3 text-center text-slate-500">暂无出入金记录</td></tr>';
        return;
      }
      var hide = window.__sensitiveHidden;
      var cloud = window.__isCloudMode || window.__acceptanceReadOnly;
      tbody.innerHTML = sorted.map(function (r) {
        const amt = Number(r.amount);
        var amtStr = hide ? '***' : ((amt >= 0 ? '+' : '') + '$' + amt.toLocaleString());
        var ops = cloud ? '' : '<td class="p-3"><div class="flex justify-between items-center gap-2 whitespace-nowrap"><button type="button" class="btn-fund-edit px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-sm whitespace-nowrap" data-index="' + r._i + '">编辑</button><button type="button" class="btn-fund-delete px-2 py-1 rounded bg-red-100 hover:bg-red-200 text-red-700 text-sm whitespace-nowrap" data-index="' + r._i + '">删除</button></div></td>';
        return '<tr data-index="' + r._i + '"><td class="p-3">' + r.date + '</td><td class="p-3 text-right">' + amtStr + '</td><td class="p-3">' + gmText(hide ? '***' : r.note || '-') + '</td>' + ops + '</tr>';
      }).join('');
    }

    var _typeTagStyle = {
      '定投': 'background:#4A3D7C;color:#fff;', '投弹': 'background:#BFA960;color:#2d2a3e;',
      '投机': 'background:#e2e8f0;color:#475569;', '现金管理': 'background:#94a3b8;color:#fff;',
      '再平衡': 'background:#246450;color:#fff;',
      '分红': 'background:#0d9488;color:#fff;',
      '合股拆股': 'background:#c2410c;color:#fff;',
    };
    function _typeTag(t) {
      var s = _typeTagStyle[t] || 'background:#e2e8f0;color:#475569;';
      return '<span class="px-2 py-0.5 rounded text-xs" style="'+s+'">' + (t||'--') + '</span>';
    }
    var TRADE_TYPE_FILTER_OPTIONS = ['定投', '投弹', '投机', '再平衡', '现金管理', '分红', '合股拆股'];
    var TRADE_TYPE_FILTER_DEFAULT = ['定投', '投弹', '投机', '再平衡'];
    function _setTradeTypeFilterBtnStyle(btn, active) {
      if (!btn) return;
      if (active) {
        btn.style.background = 'var(--deep-purple)';
        btn.style.color = '#fff';
        btn.style.border = '1px solid var(--deep-purple)';
      } else {
        btn.style.background = '#fff';
        btn.style.color = 'var(--deep-purple)';
        btn.style.border = '1px solid var(--deep-purple)';
      }
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    function syncTradeTypeAllBtn() {
      var allBtn = document.querySelector('.trade-type-filter-btn[data-type="__all__"]');
      var typeBtns = document.querySelectorAll('.trade-type-filter-btn[data-type]:not([data-type="__all__"])');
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
      document.querySelectorAll('.trade-type-filter-btn[data-type]:not([data-type="__all__"])').forEach(function (b) {
        if (b.getAttribute('aria-pressed') === 'true') selected.push(b.dataset.type);
      });
      return selected;
    }
    function initTradeTypeFilters() {
      setTradeTypeFilters(TRADE_TYPE_FILTER_DEFAULT);
    }
    function refreshTradeSymbolOptions() {
      var sel = document.getElementById('tradeFilterSymbol');
      if (!sel) return;
      var prev = sel.value || '__all__';
      var set = {};
      (trades || []).forEach(function (r) { if (r && r.symbol) set[r.symbol] = true; });
      var symbols = Object.keys(set).sort();
      var html = '<option value="__all__">全部</option>';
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
        tbody.innerHTML='<tr><td colspan="9">数据待核实</td></tr>';
        return;
      }
      const withIndex = trades.map(function (r, i) { return Object.assign({}, r, { _i: i }); });
      var symSel = document.getElementById('tradeFilterSymbol');
      var symFilter = symSel ? symSel.value : '__all__';
      var typeFilters = getSelectedTradeTypes();
      var filtered = withIndex.filter(function (r) {
        if (!inLedgerEra(r)) return false;
        if (symFilter !== '__all__' && r.symbol !== symFilter) return false;
        if (!typeFilters.length) return false;
        if (typeFilters.indexOf(r.type || '') < 0) return false;
        return true;
      });
      const sorted = sortByDateDesc(filtered, 'date');
      var hide = window.__sensitiveHidden;
      var cloud = window.__isCloudMode || window.__acceptanceReadOnly;
      if (!sorted.length) {
        var emptyText = trades.length === 0 ? '暂无交易明细' : '当前筛选下无交易明细';
        var colSpan = cloud ? 5 : 9;
        tbody.innerHTML = '<tr><td colspan="' + colSpan + '" class="p-3 text-center text-slate-500">' + emptyText + '</td></tr>';
        return;
      }
      tbody.innerHTML = sorted.map(function (r) {
        var autoBadge = r.auto ? ' <span class="text-xs px-1.5 py-0.5 rounded" style="background:#e0e7ff;color:#3730a3;">自动</span>' : '';
        var editBtn = (cloud || r.auto) ? '' : '<button type="button" class="btn-trade-edit px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-sm whitespace-nowrap" data-index="' + r._i + '">编辑</button>';
        var delBtn = cloud ? '' : '<button type="button" class="btn-trade-delete px-2 py-1 rounded bg-red-100 hover:bg-red-200 text-red-700 text-sm whitespace-nowrap" data-index="' + r._i + '">删除</button>';
        var ops = cloud ? '' : '<td class="p-3"><div class="flex justify-between items-center gap-2 whitespace-nowrap">' + editBtn + delBtn + '</div></td>';
        var priceStr = r.price != null ? '$' + Number(r.price).toFixed(2) : '--';
        var sharesStr = hide ? '***' : (r.shares != null ? r.shares : '--');
        var commStr = hide ? '***' : ('$' + Number(r.commission || 0).toFixed(2));
        var totalAmt = (r.price != null && r.shares != null) ? r.price * r.shares : null;
        var totalStr = hide ? '***' : (totalAmt != null ? '$' + totalAmt.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '--');
        return '<tr data-index="' + r._i + '"><td class="p-3">' + r.date + '</td><td class="p-3">' + r.symbol + '</td><td class="p-3">' + r.action + '</td><td class="p-3 text-right">' + priceStr + '</td><td class="p-3 text-right cloud-hide-col">' + sharesStr + '</td><td class="p-3 text-right col-commission cloud-hide-col">' + commStr + '</td><td class="p-3 text-right cloud-hide-col">' + totalStr + '</td><td class="p-3 col-type">' + _typeTag(r.type) + autoBadge + batchNote(r) + '</td>' + ops + '</tr>';
      }).join('');
    }
    async function loadTradeSummary(period) {
      const ticket = ++summaryGeneration;
      if (period) summaryPeriod = period;
      document.querySelectorAll('.sum-period-btn').forEach(btn => {
        const active = btn.dataset.period === summaryPeriod;
        btn.style.background = active ? 'var(--deep-purple)' : '#fff';
        btn.style.color = active ? '#fff' : 'var(--deep-purple)';
      });
      const money = {sumInflow:'total_inflow', sumOutflow:'total_outflow', sumCommission:'total_commission'};
      for (const id of [...Object.keys(money), 'sumCashUtil', 'tradeCount']) document.getElementById(id).textContent = '—';
      const data = await apiGet('/api/trade-summary?period=' + summaryPeriod + '&era=' + ledgerEra());
      if (ticket !== summaryGeneration) return;
      document.getElementById('tradeCount').textContent = data?.trade_count == null ? '暂无有效汇总' : '成交 ' + data.trade_count + ' 笔';
      for (const [id,key] of Object.entries(money)) {
        document.getElementById(id).textContent = window.__isCloudMode ? '***' : data?.[key] == null ? '—' : _usd(data[key]);
      }
      if (data?.cash_utilization_pct != null) document.getElementById('sumCashUtil').textContent = data.cash_utilization_pct + '%';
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
      const [data, settings, book] = await Promise.all([apiGet('/api/trades'), apiGet('/api/gmas/settings'),
        window.__isCloudMode ? null : apiGet('/api/gmas/signal-history')]);
      if (ticket !== ledgerGeneration) return;
      ledgerBoundary = settings?.v2_start_date || '';
      ledgerEvents.clear();
      for (const entry of book?.entries || []) {
        for (const event of entry.events || []) ledgerEvents.set(event.batch_id, {month:entry.signal_month,state:event.status});
      }
      renderFundTable();
      tradesFailed = !Array.isArray(data);
      trades = Array.isArray(data) ? data : [];
      refreshTradeSymbolOptions();
      renderTradesTable();
      try { renderTradeCalendar(trades.filter(inLedgerEra)); }
      catch (e) { console.error('renderTradeCalendar 失败（已隔离）:', e); }
    }

    // ========== 主导航切换（支持 hash 路由同步；_skipHash=true 用于 __applyRoute 内部调用）==========
    function showSection(sectionId, _skipHash) {
      document.querySelectorAll('.section-content').forEach(el => el.classList.add('hidden'));
      document.querySelectorAll('.nav-btn').forEach(el => { el.classList.remove('bg-white/20'); el.style.background = ''; });
      const section = document.getElementById('section-' + sectionId);
      const btn = document.querySelector('.nav-btn[data-section="' + sectionId + '"]');
      if (section) section.classList.remove('hidden');
      if (btn) { btn.classList.add('bg-white/20'); btn.style.background = 'rgba(255,255,255,0.2)'; }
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
        var hsub = (hr && hr.sub) || (window.__isCloudMode ? 'trades' : 'fund');
        if (window.__isCloudMode && hsub === 'fund') hsub = 'trades';
        showHistoryTab(hsub, true);
      }
      // 懒加载：首次切换到信号/复盘时才触发耗时 API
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

    // ========== 交易历史子标签（支持 hash 路由同步；_skipHash=true 用于 __applyRoute 内部调用）==========
    function showHistoryTab(tab, _skipHash) {
      if (window.__isCloudMode && tab === 'fund') tab = 'trades';
      document.querySelectorAll('.history-tab').forEach(el => {
        el.classList.remove('tab-active');
        el.style.color = 'var(--benchmark-gray)';
      });
      const active = document.querySelector('.history-tab[data-tab="' + tab + '"]');
      if (active) { active.classList.add('tab-active'); active.style.color = 'var(--deep-purple)'; }
      document.getElementById('panel-fund').classList.toggle('hidden', tab !== 'fund');
      document.getElementById('panel-trades').classList.toggle('hidden', tab !== 'trades');
      if (!_skipHash && window.__updateRouteHash) window.__updateRouteHash('history', tab);
    }

    // ========== 弹窗显示/隐藏 ==========
    function openModal(id) {
      const modal = document.getElementById(id);
      if (modal) { modal.classList.remove('hidden'); modal.classList.add('flex'); }
    }
    function closeModal(id) {
      const modal = document.getElementById(id);
      if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
    }

// --- tab: signals ---
// ========== GMAS 决策中心渲染 ==========
    function _$(id) { return document.getElementById(id); }
    function _usd(v) { if (window.__sensitiveHidden) return '***'; return v != null ? '$' + Number(v).toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2}) : '--'; }
    function _m(v) { return window.__sensitiveHidden ? '***' : v; }
    function _pct(v) { return v != null ? (v >= 0 ? '+' : '') + Number(v).toFixed(2) + '%' : '--'; }
    function _pctColor(v) { return v != null && v < 0 ? 'color:#dc2626;' : v != null && v > 0 ? 'color:#0d9488;' : ''; }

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
function gmDimensions(s){
  const m=s.monitor?.macro||{}, f=s.flags||{}, x=s.indicators||{};
  const dims=[
    ['趋势',f.long==null?'—':f.long?'长期成立':f.mid?'中期成立':'未成立','q q200 q50 ts c20','长期 Q > 0.985 × Q200。中期 Q > Q50、TS < 0.98 且 C20 > −0.005'],
    ['波动',m.vol,'ts v15 v10','TS < 0.99 且 V15 < 25 或满足修复条件（TS < 0.94、V10 < −0.05、V15 ≤ 31）得 1，否则 TS < 1.03 且 V15 < 32 得 0.5。修复 '+gmText(m.healing)],
    ['信用',m.credit,'c c100 c63','C > C100 得 0.6，C63 > −0.01 加 0.4'],
    ['利率',m.rate,'d move','D > 0.50 且 MOVE > 105 得 0.2，否则 D > 0.35 或 MOVE > 118 得 0.6，其余 1'],
    ['广度',m.breadth,'XLY SMH RSP','相对均线差 > 0 分别计 0.40、0.35、0.25']
  ];
  return '<div class="dims">'+dims.map(([title,value,keys,rule])=>
    `<details><summary>${title} · ${gmText(value)}</summary>${keys.split(' ').map(k=>k.toUpperCase()+' '+(x[k]?.toFixed(5)??'—')).join('<br>')}<p>${rule}</p></details>`).join('')+'</div>';
}
function gmOrders(plan){
  if(!plan.simulation && !plan.execution_allowed) return '';
  const leg=(name,rows)=>'<h3>'+name+'</h3>'+ (rows.map(r=>
    `<p>${gmText(r.symbol)} · ${gmText(_m(r.quantity))} 股 × $${Number(r.price).toFixed(2)} · ${_usd(r.amount)}</p>`).join('')||'无');
  return leg('01 卖出',plan.sell_orders)+leg('02 买入',plan.buy_orders)+
    (plan.sell_orders.length?'<p class="note">卖出成交入账后重新核对资金，再计算买入。</p>':'')+
    `<h3>03 资金复核</h3>预算 ${_usd(plan.budget)} · 费用 ${_usd(plan.fees)} · 剩余 ${_usd(plan.cash_after)} · 残余漂移 ${gmPercent(plan.residual_drift)}`;
}
function gmLocal(cfg,p){
  if(window.__isCloudMode) return '<p class="note">云端只读 · 不可执行</p>';
  if(window.__acceptanceReadOnly) return '<p class="note">只读验收模式 · 不可执行</p>';
  const refs=cfg.fund_refs||[];
  return `<article><button id="gm-reload">卖出后重算 / 刷新</button>
    ${p.ledger_version?`<form id="gm-check"><label>券商可用现金（USD） <input name="available" required type="number" min="0" step=".01"></label>
      <label><input type="checkbox" required> 已核实成交入账且无未清挂单</label><button>确认资金并重算</button></form>`:''}
    <form id="gm-preview"><label>模拟新增资金（USD） <input name="cash" required type="number" min="0" step=".01"></label><button>模拟调仓</button></form>
    <div id="gm-result"></div></article>
    <details><summary>业务设置 · 固定死区 8%</summary><form id="gm-settings">
    <label>分界日 <input required name="start" type="date"></label>
    <label>交易单位（股） <input required name="step" type="number" min="0.000001" max="1" step="any"></label>
    <label>资金来源 <select name="source"><option value="none">无新增资金</option><option value="posted">已入账资金</option></select></label>
    ${refs.map((ref,i)=>`<label><input type="checkbox" name="ref" value="${i}" ${cfg.linked_fund_ids?.includes(ref)?'checked':''}> 入金记录 ${i+1} · ${gmText(_m(ref))}</label>`).join('')}
    <button>保存并重新核对资金</button></form></details>`;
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
    root.innerHTML='数据待核实 · 加载失败或快照不一致，已暂停执行。<button>重试</button>';
    root.querySelector('button').onclick=loadSignals;
    return;
  }
  updateGlobalStatusBar({dataAsOf:gmText(s.quality.as_of)});
  const age=Date.now()-Date.parse(p.quote_time);
  const fresh=age>=0&&age<600000;
  const missing=cloud?[]:(s.quality.missing_symbols||[]);
  const allowed=!window.__acceptanceReadOnly&&fresh&&!cloud&&w&&['pending','partial','deferred'].includes(a.execution_status)&&
    p.quote_time && p.quote_time===s.quality.fetched_at&&p.snapshot_id===a.snapshot_id&&p.execution_allowed===true&&s.quality.status==='ready'&&!s.issue&&!s.review_required;
  root.innerHTML=`<article class="hero"><div class="gold">GMAS · 最近正式定档　${gmText(a?.as_of)}</div>
    <h2>${a?gmText(a.gear)+' · '+gmLabel(a.scenario):'暂无正式定档'}</h2>
    <p>执行日 ${gmText(a?.deferred_to||a?.execution_date)} · ${cloud?'云端只读':gmLabel(a?.execution_status)} · ${allowed?'可按清单手动执行':'不可执行'}</p>
    ${!a?'<p>等待正式定档 · 实盘分界日 '+gmText(cfg.v2_start_date)+'</p>':''}
    ${s.issue||!['ready','provisional'].includes(s.quality.status)?'<p>数据待核实 · 暂停执行</p>':''}
    <p class="gold">月中不交易，仅月末收盘定档</p></article>
    <article><h3>监控候选（预计值） · ${gmText(s.monitor?.gear)} ${gmLabel(s.monitor?.scenario)}</h3>
    数据日 ${gmText(s.quality.as_of)} · ${s.quality.status==='partial'?'数据不全':gmLabel(s.quality.status)} · 宏观分 ${gmText(s.monitor?.macro?.score)}
    <p>采集 ${gmText(s.quality.fetched_at)} · 仅供观察，月末收盘正式定档</p>
    ${mw?`<p class="note">预计目标配置</p><table><tr>${mw.map((_,i)=>'<th>'+gmAssets[i]+'</th>').join('')}</tr><tr>${mw.map(v=>'<td>'+gmPercent(v)+'</td>').join('')}</tr></table>`:''}
    ${missing.map(k=>gmText(k)+' · '+gmText(s.quality.reasons?.[k])).join(' / ')}
    ${gmDimensions(s)}</article>
    <article><h3>正式目标</h3>${w?`<table><tr>${w.map((_,i)=>'<th>'+gmAssets[i]+'</th>').join('')}</tr><tr>${w.map(v=>'<td>'+gmPercent(v)+'</td>').join('')}</tr></table>`: '等待月末定档'}
    <p>定档漂移 ${gmPercent(p.drift)} · 最新漂移 ${gmPercent(p.latest_drift)} · 死区 8% · ${cloud?'资金信息已隐藏':gmLabel(cfg.cash_source)}</p>
    <p class="note">${p.execution_allowed&&!fresh?"报价失效，请刷新":gmLabel(p.decision)} · ${gmLabel(p.block_reason||p.reason||s.issue||a?.scenario||(!a&&s.quality.as_of<cfg.v2_start_date&&['ready','provisional'].includes(s.quality.status)?'before_start':null))} ${a?.defer_suggested?'FOMC 建议顺延，待确认':''}</p>
    ${allowed?gmOrders(p):''}</article>
    <div id="gm-error" role="alert"></div>${gmLocal(cfg,p)}
    <details><summary>正式月末历史 · ${h.entries.length}</summary>${h.entries.slice().reverse().map(r=>gmText(r.as_of)+' · '+gmText(r.gear)+' · '+gmLabel(r.scenario)+' · 修订 '+gmText(r.revision)).join('<br>')||'暂无历史'}</details>
    <a class="underline" href="#review/archive">查看 v1.3.1 只读归档 →</a>`;
  if(cloud||window.__acceptanceReadOnly) return;
  if(allowed) setTimeout(()=>{
    if(id!==signalRequest) return;
    ++signalRequest;
    root.innerHTML='清单需刷新，请重新核对资金。<button>刷新</button>';
    root.querySelector('button').onclick=loadSignals;
  },Math.min(60000,600000-age));
  _$('gm-reload').onclick=loadSignals;
  const form=_$('gm-settings');
  form.elements.start.value=cfg.v2_start_date;
  form.elements.step.value=cfg.quantity_step;
  form.elements.source.value=cfg.cash_source;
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
