"""Run as python3 -m scripts.import_gmas_backtest PATH_TO_OFFLINE_ROOT."""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from engines.gmas_engine import ASSETS, features, signal
from engines.gmas_market import START, END, load
from engines.gmas_rebalance import decide, execute

INITIAL = 100000.
FEE = .0005


def metrics(nav, idx):
    x = np.asarray(nav)
    years = (idx[-1]-idx[0]).days/365.25
    return dict(multiple=x[-1], cagr=x[-1]**(1/years)-1,
                volatility=np.std(np.diff(x)/x[:-1],ddof=1)*np.sqrt(252),
                max_drawdown=min(x/np.maximum.accumulate(x)-1),
                annual=pd.Series(x,index=idx).groupby(idx.year).last().pipe(
                    lambda y: y/y.shift(fill_value=1)-1).to_dict())


def benchmark(op, close, deposits):
    cash, qty, nav = INITIAL, 0, [1.]
    for i in range(1,len(close)):
        flow = deposits.get(i,0)
        base = cash + qty*close[i-1] + flow
        cash += flow
        if i==1 or flow:
            buy = np.floor(cash/(op[i]*(1+FEE)))
            cash -= buy*op[i]*(1+FEE)
            qty += buy
        nav.append(nav[-1]*(cash+qty*close[i])/base)
    return nav


def simulate(market, indicators, monthly=0):
    f, idx, op, close, prior, audit = market
    dates = idx.strftime('%Y-%m-%d')
    ends = set(np.flatnonzero(idx.month[:-1]!=idx.month[1:]))
    deposits = {i+1:monthly for i in ends}
    cash, qty, previous = INITIAL, np.zeros(5), None
    pending = None
    nav, weights, trades, signals = [], [], [], []
    twr = 1.
    for i, date in enumerate(dates):
        flow = deposits.get(i,0)
        base = INITIAL if not i else cash+qty@close[i-1]+flow
        cash += flow
        if i:
            changed = prior[i]!=close[i-1]
            if changed.any():
                old = qty[changed]*close[i-1,changed]
                qty[changed] = np.floor(old/prior[i,changed])
                cash += sum(old-qty[changed]*prior[i,changed])
        if pending:
            row = pending
            pending = None
            qty, cash, sold, bought = execute(qty,cash,op[i],np.array(row['weights']),
                                             row['reason'],flow,FEE)
            previous = row['gear']
            if sold+bought:
                trades.append(dict(date=date, signal=row['date'], reason=row['reason'],
                                   sell=sold/base,buy=bought/base,fee=(sold+bought)*FEE/base))
        value = qty@close[i]+cash
        twr *= value/base
        nav.append(twr)
        if i in ends:
            row = signal(indicators.loc[idx[i]],closed=True,current=True,tradable=True)
            row['date'] = date
            if row['gear']:
                # Contribution is credited at next open, once. T drift excludes it.
                reason, drift = decide(qty,cash,close[i],row['weights'],row['gear'],previous)
                row.update(reason='cash_fill' if monthly and reason=='hold' else reason,
                           drift=drift)
                pending = row
            signals.append(row)
            weights.append(dict(date=date,actual=list(qty*close[i]/value),cash=cash/value))
    summary = dict(metrics=metrics(nav,idx), trades=len(trades),complete_months=len(ends),
                   skipped=[s['date'] for s in signals if not s['gear']],
                   monthly=monthly, contributions=len(ends) if monthly else 0,
                   gear_counts=pd.Series([s['gear'] for s in signals]).value_counts().to_dict())
    daily = pd.DataFrame(dict(date=dates,nav=nav))
    for name in ('QQQ','QLD'):
        prices = f.loc[idx,name].values
        opens = market[2][:,0] if name=='QLD' else f.loc[idx,'qqq_open'].values
        daily[name] = benchmark(opens,prices,deposits)
        summary[name] = metrics(daily[name],idx)
    return dict(summary=summary,nav=daily.to_dict('records'),signals=signals,
                weights=weights,trades=trades)


def build(root):
    market = load(root)
    f,idx,_,_,_,audit = market
    indicators = features(f,f.index,historical=True)
    result = simulate(market,indicators)
    recurring = simulate(market,indicators,1000)
    alt = features(f.assign(IRX=f.IRX.ffill(limit=1)),f.index,historical=True)
    result['summary']['irx_previous_session_sensitivity'] = simulate(market,alt)['summary']
    result['summary'].update(recurring=recurring['summary'],audit=audit,
        assets=ASSETS, initial=INITIAL, step=1, one_way_fee=FEE,
        policy='First valid month end, next open. Missing signals hold. Monthly flow before first open after each complete month. TWR.',
        proxy='Previous close conversion, residual cash. Synthetic bill uses previous IRX. QQQM gap uses QQQ.')
    for key in ['nav','signals','weights','trades']:
        result[key+'_recurring'] = recurring[key]
    return result


def write(result,directory):
    directory.mkdir(exist_ok=True,parents=True)
    for key in ['summary','nav','signals','weights','trades']:
        doc = dict(strategy='GMAS-family-V1.4',start=START,end=END,data=result[key])
        if key!='summary':
            doc['recurring']=result[key+'_recurring']
        (directory/f'gmas-20y-{key}.json').write_text(json.dumps(doc,allow_nan=False,
            separators=(',',':'),ensure_ascii=False)+'\n',encoding='utf-8')


if __name__=='__main__':
    result = build(Path(sys.argv[1]))
    write(result,Path(__file__).resolve().parents[1]/'data/backtest')
    print(result['summary']['metrics'],result['summary']['skipped'])
