"""Read-only era review, frozen history and reproducible fixed-position scenarios."""
from datetime import date, datetime, timedelta, timezone

import numpy as np

from .gmas_engine import ASSETS
from .gmas_history import DEFAULTS, history
from .gmas_live import NY, fingerprint, read, calendar, cuts, VERSION
from .gmas_orders import ledger, Problem
from .gmas_rebalance import decide
from .gmas_public import D, N, P, STATUS, OLD, HISTORY, RULES, REVIEW, project, numbers


def theory(server, dates, prices):
    """Fractional close proxy, rebalanced on execution close with symmetric fees.
    Never bridge a gap in execution records or required prices.
    """
    out = [None]*len(dates)
    if not dates:
        return out
    snaps = history(server.DATA_DIR)['entries']
    if not snaps:
        return out
    # Reconstruct before rebasing periods so that drift survives a period boundary.
    first = snaps[0]['execution_date']
    if first > dates[-1]:
        return out
    order = {r['execution_date']: r for r in snaps}
    sessions = calendar().sessions_in_range(first, dates[-1]).strftime('%Y-%m-%d')
    days = sorted(set(sessions).union(d for d in dates if d >= first))
    series = {}
    value = 1.
    previous_month = first[:7]
    q, cash, gear = np.zeros(5), 1., None
    for day in days:
        if day not in sessions:
            series[day] = value
            continue
        row = order.get(day)
        if day[:7] != previous_month and not row:
            return _rebase(series, dates)
        previous_month = day[:7]
        current = []
        for i, sym in enumerate(ASSETS):
            px = prices.get(sym, prices.get(sym.replace('.', '-'), ([], {})))[1].get(day)
            if not px and (q[i] or row and row['weights'][i]):
                return _rebase(series, dates)
            current.append(px or 1.)
        px = np.array(current)
        value = float(q@px+cash)
        if row:
            target = np.array(row['weights'])
            reason, _ = decide(q, cash, px, target, row['gear'], gear)
            gear = row['gear']
            if reason != 'hold':
                net = value
                for _ in range(6):
                    net = value-.0005*abs(net*target-q*px).sum()
                q, cash, value = net*target/px, 0., net
        series[day] = value
    return _rebase(series, dates)


def _rebase(series, dates):
    base = next((series[d] for d in dates if d in series), None)
    return [100*(series[d]/base-1) if d in series else None for d in dates]


def _account(server, era, period):
    from .account_nav import report as nav
    data = nav(server, 'returns-overview', era, 'all', review=True)
    key = 'since' if period == 'all' else period
    card = data.get('cards', {}).get(key, {})
    chart = data.get('chart', {}).get(key, {})
    mw = card.get('mwr_pct')
    dca = (chart.get('dca') or [None])[-1]
    model = chart.get('theory') or chart.get('gmas') or [None]
    twr = card.get('pct')
    gap = twr-model[-1] if twr is not None and None not in model else None
    return dict(nav=card.get("nav"), net_flow=card.get("net_flow"), pnl=card.get("usd"),
                real_twr=twr, real_mwrr=mw, tracking_gap=gap, dca_return=dca,
                excess_return=None if mw is None or dca is None else round(mw-dca, 2))


def _review(server, start, end, period):
    trades, funds = server.get_trades(), server.get_fund_records()
    dates = date.fromisoformat(end)
    limits = {'1m':dates.replace(day=1), '3m':dates.replace(day=1,month=1+3*((dates.month-1)//3)),
              '1y':dates.replace(day=1,month=1),'1y_roll':dates-timedelta(days=365)}
    low = max(start, str(limits.get(period, date.min)))
    rows, matched = [], {}
    for snap in history(server.DATA_DIR)['entries']:
        day = snap.get('deferred_to', snap['execution_date'])
        if not low <= day <= end:
            continue
        try:
            qty, cash = ledger(trades, funds, snap['as_of'])
            prices = [snap['prices'][s] for s in ASSETS]
            reason, drift = decide(qty, cash, prices, snap['weights'], snap['gear'], snap['previous_gear'])
        except (Problem, ValueError, KeyError):
            reason, drift = 'unknown', None
        events = snap.get('events', [])
        refs = {}
        valid = bool(events)
        for e in events:
            ids = e.get('trade_refs', [])
            if (any(type(i) is not int or not 0 <= i < len(trades) or i in matched or i in refs for i in ids)
                    or fingerprint([trades[i] for i in ids]) != e.get('evidence')):
                valid = False
                break
            refs.update({i:e['batch_id'] for i in ids})
        if valid and events[-1]['status']=='completed' and not refs:
            valid = False
        state = events[-1]['status'] if valid else 'unknown'
        if valid:
            matched.update(refs)
            if (reason=='hold' and refs and any(sum(e.get('used',{}).values())>0 for e in events)
                    and all(trades[i].get('rebalance_reason')=='cash_fill'
                            and trades[i]['action']=='买入' for i in refs)):
                reason='cash_fill'
        rows.append(dict(date=day, gear=snap['gear'], previous=snap['previous_gear'],
                         reason=reason, drift=drift, status=state, refs=refs if valid else {}))
    records = [dict(index=i, date=r['date'], symbol=r['symbol'], action=r['action'], type=r.get('type'),
                    commission=r.get('commission',0), batch_id=matched.get(i))
               for i,r in enumerate(trades) if low <= r['date'] <= end
               and r.get('type') not in ('分红','合股拆股')]
    assessed = [r for r in rows if r['reason'] != 'unknown']
    drift = [r['drift'] for r in assessed]
    known = rows and len(rows)==len(assessed) and all(r['status'] in ('completed','skipped','exception') for r in rows)
    achieved = sum((r['status']=='completed' and bool(r['refs'])) or
                   (r['status']=='skipped' and r['reason']=='hold') for r in rows)
    return dict(period=period, start=low, end=end, snapshots=rows, records=records,
                status='ready' if low <= end else 'unavailable',
                discipline_score=100*achieved/len(rows) if known else None,
                switches=sum(bool(r['previous'] and r['previous']!=r['gear']) for r in rows),
                hold_pct=100*sum(r['reason']=='hold' for r in assessed)/len(assessed) if assessed else None,
                avg_drift=sum(drift)/len(drift) if drift else None, max_drift=max(drift,default=None),
                counts={k:sum(t['type']==k for t in records) for k in ('定投','投弹','再平衡')},
                unlinked=sum(not t['batch_id'] for t in records),
                batches=len(set(matched.values())), fees=sum(t['commission'] for t in records),
                **(_account(server,'gmas',period) if low<=end else {}))


def _archive(server, route, period, cutoff):
    from .cloud_inputs import complete_archive
    frozen = read(server.DATA_DIR/'gmas_v131_archive.json', {})
    if frozen and frozen.get('cutoff')!=cutoff:
        return dict(status='invalid')
    raw = frozen if frozen else read(server.SIGNAL_HISTORY_FILE,{})
    by_day = {}
    for entry in raw.get('entries',[]):
        day = entry.get('date')
        if not day or day>cutoff:
            continue
        origin = entry.get('source')
        if origin not in ('recorded','reconstructed','derived'):
            origin = {True:'reconstructed', False:'recorded'}.get(entry.get('backfilled'),'unknown')
        priority = ('unknown','derived','reconstructed','recorded')
        if day not in by_day or priority.index(origin)>priority.index(by_day[day]['source']):
            by_day[day] = dict(entry,source=origin)
    entries = [by_day[d] for d in sorted(by_day)]
    last = entries[-1] if entries else {}
    status = 'ready' if entries else 'unavailable'
    if route=='meta':
        return dict(cutoff=cutoff, status=status, complete=complete_archive(frozen),
                    source='frozen' if frozen else 'derived')
    if route=='signal-history':
        return dict(entries=entries, status=status, version=raw.get('version',1))
    if route=='signals':
        if frozen.get('signals'):
            if (frozen['signals'].get('date') or cutoff)>cutoff:
                return dict(status='invalid')
            return dict(frozen['signals'], status='ready')
        return dict(status=status, date=last.get('date'), monthly_signal={k:last.get(k) for k in ('S','M')},
                    risk_budget={k:last.get(k) for k in ('RR','K','R')})
    if route=='stress-test':
        return frozen.get('stress') or dict(status='unavailable')
    if route=='reserve' and frozen.get('reserve'):
        return frozen['reserve']
    if route=='review' and frozen.get('review',{}).get(period):
        return dict(frozen['review'][period], period=period, source='frozen')
    if frozen:
        return dict(status='unavailable')
    trades = [t for t in server.get_trades() if t['date']<=cutoff]
    bombs = [t for t in trades if t.get('type')=='投弹']
    if route=='reserve':
        funds = [r for r in server.get_fund_records() if r['date']<=cutoff]
        pool = server.compute_reserve_pool(trades, fund_records=funds)
        total = pool['total_injected']
        return dict(count=len(bombs), pct=100*pool['total_toundan_used']/total if total>0 else None,
                    source='derived', **pool)
    if not entries:
        return dict(status='unavailable',period=period)
    return dict(period=period, source='derived', **_account(server,'v131',period))


# QQQM, BRK.B, IAU, BOXX daily shocks. QLD compounds daily at twice Nasdaq.
SHOCKS = {
    '科技下跌': [(-.03,-.005,.002,.0001)]*8,
    '高波震荡': [(-.08,-.025,.01,0),(.085,.025,-.01,0)]*10,
    '利率冲击': [(-.02,-.01,-.025,.0002)]*5,
    '流动性危机': [(-.055,-.04,-.03,-.001)]*5,
    '双锚承压': [(-.01,-.035,-.04,0)]*5,
    '月中暴跌': [(-.12,-.045,.01,0),(-.07,-.02,.02,0)],
    '换挡后反弹': [(.045,.02,-.01,0)]*5,
}
GEARS = {'G1':[.4,.2,.22,.18,0], 'G2':[0,.62,.22,.16,0],
         'G3':[0,0,.38,.35,.27], 'G4':[0,0,0,0,1]}
PORTS = ['current',*GEARS]


def stress(weights, returns):
    w = np.array([weights,*GEARS.values()])
    scenarios = {}
    for name, moves in SHOCKS.items():
        a = np.array(moves)
        gross = 1+np.column_stack((2*a[:,0],a))
        scenarios[name] = dict(zip(PORTS,(100*(w@(gross.prod(axis=0)-1))).tolist()))
    # Each five-day block uses the same indices for all assets and portfolios.
    rng = np.random.default_rng(20270104)
    ids = (rng.integers(0,len(returns)-4,(2000,6,1))+np.arange(5)).reshape(-1,30)
    paths = np.cumprod(1+returns[ids],axis=1)
    nav = 1 + (paths-1)@w.T
    peak = np.maximum.accumulate(np.maximum(1,nav),axis=1)
    dd = (nav/peak-1).min(axis=1)*100
    stats = {}
    for i,k in enumerate(PORTS):
        ret = (nav[:,-1,i]-1)*100
        lo,mid,hi = np.percentile(ret,[5,50,95]).tolist()
        stats[k] = dict(p05=lo,p50=mid,p95=hi,loss=100*float((ret<0).mean()),
                        tail=float(ret[ret<=lo].mean()),dd05=float(np.percentile(dd[:,i],5)))
    return dict(status='ready', scenarios=scenarios, percentiles=stats,
                assumptions=dict(days=30,seed=20270104,block=5,paths=2000))


def _stress(server, today, now):
    cache = read(server.DATA_DIR/'gmas_market_cache.json',{})
    syms = [s.replace('.','-') for s in ASSETS]
    if cache.get('version')!=VERSION or not isinstance(cache.get('key'),list) or len(cache['key'])!=3:
        return dict(status='unavailable')
    day = cache['key'][1]
    session, provisional, _ = cuts(now)
    if provisional:
        session = calendar().previous_session(session)
    if cache['key'][2] or day!=str(session.date()):
        return dict(status='unavailable')
    data = cache.get('data',{})
    if not day or day>today or any(s in cache.get('errors',{}) or day not in data.get(s,{}) for s in syms):
        return dict(status='unavailable')
    try:
        q,cash = ledger(server.get_trades(),server.get_fund_records(),today)
        amounts = q*np.array([data[s][day][0] for s in syms])
        nav = cash+sum(amounts)
        sessions = calendar().sessions_in_range(str(date.fromisoformat(day)-timedelta(days=210)),day)[-127:]
        prices = np.array([[data[s][d][1] for s in syms] for d in sessions.strftime('%Y-%m-%d')])
        if nav<=0 or not np.isfinite(prices).all() or prices.min()<=0 or not np.isfinite(amounts).all():
            return dict(status='unavailable')
        return dict(stress(amounts/nav, prices[1:]/prices[:-1]-1), as_of=day)
    except (Problem,KeyError,ValueError,TypeError,IndexError):
        return dict(status='unavailable')


def report(server, route, period='all'):
    now = server.app.config.get('GMAS_CLOCK', lambda:datetime.now(timezone.utc))()
    today = str(now.astimezone(NY).date())
    state = read(server.MODEL_STATE_FILE,{})
    boundary = state.get('gmas',{}).get('v2_start_date',DEFAULTS['v2_start_date'])
    if route=='gmas/review':
        result = _review(server,boundary,today,period)
        if today >= boundary:
            result['waiting_confirmation'] = not history(server.DATA_DIR)['entries']
        if today < boundary:
            from .account_nav import report as nav
            result['not_started'] = nav(server, 'returns-overview', 'gmas').get('not_started', False)
    elif route=='gmas/stress-test':
        result = _stress(server,today,now)
    else:
        cutoff = min(today,str(date.fromisoformat(boundary)-timedelta(days=1)))
        result = _archive(server,route.removeprefix('archive/v131/').removeprefix('strategy-'),period,cutoff)
    return dict(result,m4=True)


def public(route,data):
    common = dict(m4=N,status=STATUS,source=frozenset(['derived','frozen']))
    if route=='gmas/stress-test':
        stats = numbers('p05 p50 p95 loss tail dd05')
        rule = dict(as_of=D,assumptions=numbers('days seed block paths'),
                    scenarios={name:dict.fromkeys(PORTS,N) for name in SHOCKS},
                    percentiles=dict.fromkeys(PORTS,stats))
    elif route.endswith('review'):
        rule = dict(REVIEW,not_started=N,waiting_confirmation=N,start=D,end=D,tracking_gap=N,hold_pct=N,batches=N,switches=N,
                    unlinked=N,counts=numbers('定投 投弹 再平衡'))
    elif route.endswith('signal-history'):
        origin = frozenset(['recorded','reconstructed','derived','unknown'])
        rule = dict(HISTORY, entries=[dict(HISTORY['entries'][0],source=origin)])
    elif route.endswith('signals'):
        rule = dict(OLD,date=D)
    else:
        rule = RULES[route]
    return project(data,dict(rule, **common))
