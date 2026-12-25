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
