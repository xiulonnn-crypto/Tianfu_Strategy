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
