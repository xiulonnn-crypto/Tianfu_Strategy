"""V1.4 account returns. Replay the entire ledger before slicing by era."""
import math
from collections import defaultdict
from datetime import date, datetime, timedelta
from itertools import accumulate, groupby
from operator import mul
from statistics import mean, stdev

from .gmas_live import NY, read


def _alternating_return(pairs):
    """Isolate roots on both sides of unit daily growth.

    On [0,1] every monomial is monotone. Bound the polynomial and its
    derivative term by term, subdividing only intervals that may have
    roots and are not yet monotone. Reverse exponents for growth > 1.
    Unresolved tangencies and multiple roots are reported as unknown.
    """
    from scipy.optimize import brentq
    start, end = pairs[0][0], pairs[-1][0]
    span = end - start
    roots = set()
    budget = 4096
    for sign in (-1,1):
        terms = [(end-d if sign<0 else d-start, v) for d,v in pairs]
        derivative = [(k-1,k*v) for k,v in terms if k]
        def value(x):
            return math.fsum(v*x**k for k,v in terms)
        def bounds(poly, lo, hi):
            return (math.fsum(v*(lo if v>0 else hi)**k for k,v in poly),
                    math.fsum(v*(hi if v>0 else lo)**k for k,v in poly))
        todo = [(0.,1.)]
        while todo:
            lo,hi = todo.pop()
            budget -= 1
            if budget < 0:
                return None
            lower, upper = bounds(terms,lo,hi)
            if lower>0 or upper<0:
                continue
            low, high = bounds(derivative,lo,hi)
            if low>0 or high<0:
                if value(lo)*value(hi)<=0:
                    root = brentq(value,lo,hi,xtol=1e-15)
                    if root<=0:
                        return None
                    roots.add(-sign*span*math.log(root))
                    if len(roots)>1:
                        return None
            else:
                mid = (lo+hi)/2
                if mid==lo or mid==hi:
                    return None
                todo.extend(((lo,mid),(mid,hi)))
    if len(roots)==1:
        x = roots.pop()
        if abs(x)<=40:
            return 100*math.expm1(x)
    return None


def money_return(entries):
    """Interval XIRR in percent. Solve in log-growth space to allow losses.
    A single sign change guarantees uniqueness. For alternating flows,
    positive cumulative invested capital gives a monotone NPV near/above
    zero but not below it, so isolate remaining roots explicitly.
    """
    by_day = defaultdict(float)
    for day, amount in entries:
        by_day[day] += amount
    pairs = sorted((date.fromisoformat(d).toordinal(), v) for d, v in by_day.items() if v)
    if len(pairs) < 2 or pairs[0][1] >= 0 or pairs[-1][1] <= 0:
        return None
    start, end = pairs[0][0], pairs[-1][0]
    def balance(x):
        base = end if x < 0 else start
        return math.fsum(v * math.exp((base - d) / (end - start) * x) for d, v in pairs)
    net = balance(0)
    if any(v > 0 for _, v in pairs[:-1]):
        # Abel summation separates the two half axes. Prefix sums must
        # stay negative and suffix sums positive for a unique crossing.
        if any(x >= 0 for x in accumulate(v for _, v in pairs[:-1])) or any(
                x <= 0 for x in accumulate(v for _, v in reversed(pairs[1:]))):
            return _alternating_return(pairs)
    if not net:
        return 0.0
    lo, hi = -40., 40.
    if balance(lo) <= 0 or balance(hi) >= 0:
        return None
    for _ in range(58):
        mid = (lo + hi) / 2
        if balance(mid) > 0:
            lo = mid
        else:
            hi = mid
    return 100 * math.expm1(mid)


def valuation_rows(trades):
    """Normalize aliases only on valuation copies, never in execution evidence."""
    return [dict(t, symbol='BRK.B') if str(t.get('symbol')).strip().upper()=='BRK-B' else t
            for t in trades]


def replay(server, trades, funds, dates, index):
    """Carry holdings, pure cash and per-type lots across the cutoff."""
    flows = defaultdict(float)
    events = defaultdict(list)
    for f in funds:
        flows[f['date'][:10]] += server._signed_fund_amount(f)
    for t in trades:
        events[t['date'][:10]].append(t)
    cash = previous = 0.
    lots = defaultdict(lambda: defaultdict(float))
    last = {}
    for day in sorted(set(dates) | set(flows) | set(events)):
        flow = flows[day]
        cash += flow
        income = defaultdict(float)
        for sym, groups in lots.items():
            for group, qty in groups.items():
                income[group] -= qty * last.get(sym, 0)
        for t in events[day]:
            sym = t['symbol'].strip().upper().replace('BRK-B','BRK.B')
            qty = float(t['shares']) * (1 if t['action'] == '买入' else -1)
            groups = lots[sym]
            total = sum(groups.values())
            if server._is_corp_action(t):
                # A split is two auto rows. Keep the old ownership mix.
                if t['type'] == '合股拆股' and qty < 0:
                    continue
                if total > 0:
                    for k in groups:
                        groups[k] *= qty / total + (t['type'] == '分红')
                continue
            kind = {'定投':'dingtou','投弹':'toundan','现金管理':'cash','再平衡':'rebalance'}.get(t.get('type'),'other')
            price = float(t['price'])
            fee = float(t.get('commission') or 0)
            cash -= qty * price + fee
            income[kind] -= fee
            if qty < 0:
                if total + qty < -1e-7 or total <= 0:
                    raise ValueError('oversold')
                for k in groups:
                    sold = -qty * groups[k] / total
                    income[k] += sold * price
                    groups[k] -= sold
            else:
                groups[kind] += qty
                income[kind] -= qty * price
        nav = cash
        risk = 0.
        for sym, groups in lots.items():
            if abs(sum(groups.values())) < 1e-9:
                continue
            px = server.get_price_on_date_fast(sym, day, index)
            if not px or (day in dates and day not in index[sym][1]):
                raise ValueError('missing_quote')
            last[sym] = px
            value = sum(groups.values()) * px
            nav += value
            if sym != 'BOXX':
                risk += value
            for k, qty in groups.items():
                income[k] += qty * px
        if previous > 1e-8:
            factor = (nav - flow) / previous
        elif abs(previous) < 1e-8 and flow > 0:
            factor = nav / flow
        elif abs(previous) < 1e-8 and abs(nav) < 1e-8 and not flow:
            factor = 1.
        else:
            raise ValueError('invalid_base')
        if factor < 0 or nav < -1e-8:
            raise ValueError('invalid_base')
        yield day, nav, flow, factor, risk, income
        previous = nav


def monthly(rows):
    years = {}
    for key, group in groupby(rows, key=lambda r:r[0][:7]):
        months = years.setdefault(int(key[:4]), [None]*12)
        months[int(key[5:])-1] = (math.prod(r[3] for r in group)-1)*100
    return [dict(year=y, months=m, ytd=(math.prod(1+x/100 for x in m if x is not None)-1)*100)
            for y, m in years.items()]


def risks(server, days, returns, rf):
    dd, top = server._build_drawdown_series(returns, days)
    out = dict(drawdown_series=dict(labels=[d[5:] for d in days], values=dd),
               top3_drawdowns=top, max_drawdown_pct=abs(min(dd or [0])))
    if len(returns) >= 21:
        out['calmar_ratio'] = server._calmar_ratio_from_daily(returns, out['max_drawdown_pct'])
    if len(returns) > 1 and rf is not None:
        excess = [x-((1+rf)**(1/252)-1) for x in returns]
        sigma = stdev(excess)
        downside = math.sqrt(mean(min(0,x)**2 for x in excess))
        for key, scale in [('sharpe_ratio',sigma),('sortino_ratio',downside)]:
            if scale > 1e-12:
                out[key] = round(mean(excess)*math.sqrt(252)/scale,2)
    return out


def summary(server, trades, funds, rows, start, end):
    selected = [t for t in trades if start <= t['date'][:10] <= end and not server._is_corp_action(t)]
    amounts = [server._signed_fund_amount(f) for f in funds if start <= f['date'][:10] <= end]
    nav, risk = (rows[-1][1], rows[-1][4]) if rows else (0,0)
    return dict(total_inflow=round(sum(x for x in amounts if x>0),2),
                total_outflow=round(-sum(x for x in amounts if x<0),2),
                net_inflow=round(sum(amounts),2),trade_count=len(selected),
                total_commission=round(sum(float(t.get('commission') or 0) for t in selected),2),
                cash_utilization_pct=round(100*risk/nav,2) if nav>0 else None)


def report(server, route, era='all', period='all', *, review=False):
    cutoff = read(server.MODEL_STATE_FILE,{}).get('gmas',{}).get('v2_start_date','2027-01-04')
    clock = server.app.config.get('GMAS_CLOCK',lambda:datetime.now(NY))
    today = clock().astimezone(NY).date().isoformat()
    end = min(today,(date.fromisoformat(cutoff)-timedelta(days=1)).isoformat()) if era=='v131' else today
    start = cutoff if era=='gmas' else '0001-01-01'
    trades = valuation_rows(t for t in server.get_trades() if t['date'][:10] <= end)
    funds = [f for f in server.get_fund_records() if f['date'][:10] <= end]
    out = dict(m4=True,status='unavailable', era=era, boundary=cutoff, period=period, method='account_nav')
    if route == 'trade-summary':
        start = max(start, {'year':end[:4]+'-01-01','month':end[:7]+'-01'}.get(period,start))
        out.update(summary(server,trades,funds,[],start,end))
    elif route == 'monthly-returns':
        out.update(rows=[],method='TWR')
    else:
        out.update(cards={},chart={},risk_metrics={})
    if (route=='returns-overview' and era=='gmas' and today<cutoff and not trades+funds
            and server.TRADES_FILE.exists() and server.FUND_FILE.exists()):
        return dict(out, not_started=True)
    if not trades+funds or (start > end and route != 'returns-overview'):
        return out
    first = min(t['date'][:10] for t in trades+funds)
    inception = min((t['date'][:10] for t in trades),default=first)
    if trades:
        symbols = sorted(set(server.get_all_symbols(trades)) | {'QQQ','QQQM','QLD','IAU','BOXX','BRK.B'})
        hc,bc,market = server.fetch_histories_with_bench(symbols,*server._compute_fetch_range(trades))
        index = server._build_price_index({**hc,**bc})
        dates = {d for d in market if first<=d<=end}
    else:
        dates, index = {end}, {}
        if first < cutoff <= end:
            dates.add((date.fromisoformat(cutoff)-timedelta(days=1)).isoformat())
    try:
        ledger = list(replay(server,trades,funds,dates,index))
    except ValueError as exc:
        return dict(out,reason=str(exc))
    if era == 'gmas' and today < cutoff and ledger:
        return dict(out, not_started=True)
    end = ledger[-1][0]
    if end < start:
        return out
    out.update(status='ready',data_as_of=end)
    if route == 'trade-summary':
        out.update(summary(server,trades,funds,ledger,start,end))
        return out
    start = max(start,inception)
    rows = [r for r in ledger if r[0]>=start]
    if not rows:
        return dict(out,status='unavailable')
    out['since_date'] = start
    if route == 'monthly-returns':
        return dict(out,rows=monthly(rows))
    if era == 'gmas':
        rates = read(server.DATA_DIR/'gmas_market_cache.json',{}).get('data',{}).get('^IRX',{})
        rate_day = max((d for d in rates if d <= end),default=None)
        rf = rates[rate_day][0]/100 if rate_day else None
    else:
        rf = server.get_risk_free_us1y_annual_decimal() if trades else None
    out['risk_free_rate_pct'] = rf*100 if rf is not None else None
    periods = {'since': start, '1d':end, '1m':end[:7]+'-01','1y':end[:4]+'-01-01',
               '3m':end[:5]+f'{(int(end[5:7])-1)//3*3+1:02d}-01',
               '1y_roll':(date.fromisoformat(end)-timedelta(days=365)).isoformat()}
    for key, lower in periods.items():
        part = [r for r in rows if r[0]>=lower]
        before = ledger[:-len(part)]
        anchor, initial = before[-1][:2] if before else (part[0][0],0.)
        days = [anchor]+[r[0] for r in part]
        levels = list(accumulate((r[3] for r in part),mul,initial=1.))
        flows = [(anchor,-initial)]
        mw, dca = [None], [None]
        labels = [d[5:] for d in days]
        def comparison(sym):
            quotes = [server.get_price_on_date_fast(sym,d,index) for d in days]
            return [(q/quotes[0]-1)*100 for q in quotes] if all(quotes) else []
        bench = comparison(server.BENCHMARK_SYMBOL)
        simulated = initial
        for i,(day,nav,cashflow,*_) in enumerate(part,1):
            if cashflow:
                flows.append((day,-cashflow))
            mw.append(money_return(flows+[(day,nav)]))
            if bench and simulated is not None:
                simulated = simulated*(100+bench[i])/(100+bench[i-1])+cashflow
                if simulated<0:
                    simulated = None
                dca.append(money_return(flows+[(day,simulated)]) if simulated is not None else None)
            elif bench:
                dca.append(None)
        out['cards'][key] = dict(pct=(levels[-1]-1)*100, mwr_pct=mw[-1],
                                 usd=round(part[-1][1]+sum(x for _,x in flows),2))
        if review:
            out['cards'][key].update(nav=part[-1][1], net_flow=sum(r[2] for r in part))
        chart = dict(labels=labels,dates=days,my=[(v-1)*100 for v in levels],
                     my_mwrr=mw,bench=bench,qqq=comparison('QQQ'),dca=dca if bench else [])
        if index and end>=cutoff:
            from .m4_review import theory
            chart['theory'] = theory(server,days,index)
        out['chart'][key] = chart
        risk = risks(server,days,[r[3]-1 for r in part],rf)
        if bench:
            comparison_risk = risks(server,days,[(100+b)/(100+a)-1 for a,b in zip(bench,bench[1:])],rf)
            risk.update({'bench_'+k:v for k,v in comparison_risk.items() if k!='top3_drawdowns'})
        out['risk_metrics'][key] = risk
    if trades:
        out['legacy_security'] = server.compute_twr(trades,hc,start,end,sorted(dates))
    pnl = defaultdict(float)
    for r in rows:
        for k,v in r[5].items():
            pnl[k] += v
    gross = sum(abs(v) for v in pnl.values())
    out['strategy_driver'] = {k+'_pct':round(pnl[k]*100/gross,2) if gross else 0
                              for k in ('dingtou','toundan','rebalance','cash','other')}
    return out


def public(data):
    from .gmas_public import RULES, project, series, N, D, STATUS
    route = 'returns-overview' if 'cards' in data else 'monthly-returns' if 'rows' in data else 'trade-summary'
    rule = dict(RULES[route],m4=N,boundary=D,era=frozenset(['all','v131','gmas']),status=STATUS,
                method=frozenset(['TWR','account_nav']),since_date=D,data_as_of=D)
    if route == 'returns-overview':
        rule.update(not_started=N,legacy_security=N,chart=series(dict(rule['chart']['since'],theory=[N])),
                    strategy_driver=dict(rule['strategy_driver'],rebalance_pct=N))
    return project(data,rule)
