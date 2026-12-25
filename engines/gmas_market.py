"""Read only market columns from an offline Lab snapshot."""
import hashlib
import sqlite3

import pandas as pd
import numpy as np

START, END = '2006-06-21', '2026-10-29'


def intervals(series):
    result = []
    for _, group in series.groupby(series.ne(series.shift()).cumsum()):
        result.append([str(group.index[0].date()), str(group.index[-1].date()), group.iloc[0]])
    return result


def observations(root, end):
    lab = root/'Lab'
    macro = pd.read_csv(lab/'etf_frontier/macro.csv', index_col=0, parse_dates=True)
    sessions = macro.loc['2005-01-28':end].index
    f = macro.loc[sessions, ['VIX','VXN','TNX','MOVE']].copy()
    extra = pd.read_csv(lab/'etf_lab/market.csv', index_col=0, parse_dates=True)
    f[['VIX3M','IRX']] = extra[['VIX3M','IRX']]
    op = pd.DataFrame(index=sessions)
    with np.load(lab/'etf_frontier/full.npz') as bars:
        for k in 'QQQ QLD IAU HYG LQD IEF XLY XLP RSP SPY SMH BIL'.split():
            arr = pd.DataFrame(bars[k],index=macro.index)
            f[k], op[k] = arr[3], arr[0]
    uri = (root/'data/trading_backtest.db').resolve().as_uri()+'?mode=ro&immutable=1'
    con = sqlite3.connect(uri,uri=True)
    try:
        for k in ['BRK-B','QQQM','BOXX','^IRX']:
            a = pd.read_sql('SELECT date,open,close FROM price_daily WHERE symbol=? ORDER BY date',
                            con,params=(k,),parse_dates=['date'],index_col='date')
            if k == '^IRX':
                f['IRX'] = f.IRX.fillna(a.close)
            else:
                f[k],op[k] = a.close,a.open
    finally:
        con.close()
    return f, op


def load(root):
    f, op = observations(root, END)
    sessions = f.index
    idx = sessions[sessions >= START]
    if len(idx)!=5122 or str(idx[-1].date())!=END or not sessions.is_unique:
        raise ValueError('unexpected trading calendar')
    audit = dict(input_sha256=hashlib.sha256(pd.concat([f,op],axis=1).to_csv().encode()).hexdigest(),
                 missing={k:list(f.index[f[k].isna()].strftime('%Y-%m-%d'))
                          for k in ['MOVE','VIX3M','IRX','TNX']})
    # Proxy units are converted at previous close, retaining rounding cash.
    q = pd.Series('QQQ_pre',index=idx)
    q.loc['2020-10-14':'2025-12-31']='QQQM'
    q.loc['2026-01-01':]='QQQ_gap'
    box = pd.Series('IRX',index=idx)
    box.loc['2007-05-31':]='BIL'
    box.loc['2022-12-29':]='BOXX'
    audit.update(qqqm=intervals(q),boxx=intervals(box))
    for n in [20,63,99]:
        audit['hyg_'+str(n)] = str(f.loc['2007-04-11':].index[n].date())
    # Only the preceding published yield accrues on synthetic bill days.
    rate = (f.IRX.ffill().shift()-0.195).clip(lower=0)/25200
    f['bill'] = 100*(1+rate.loc[idx]).cumprod()
    op['bill'] = f.bill.shift()
    op.loc[idx[0],'bill'] = 100
    names = ['QLD','QQQ','BRK-B','IAU','bill']
    def select(table):
        result = table.loc[idx,names].copy()
        for mask,key,slot in [(q=='QQQM','QQQM','QQQ'),(box=='BIL','BIL','bill'),
                              (box=='BOXX','BOXX','bill')]:
            result.loc[mask,slot]=table.loc[idx[mask],key]
        if not np.isfinite(result.values).all() or result.min().min()<=0:
            raise ValueError('invalid trade data')
        return result.to_numpy()
    f["qqq_open"] = op.QQQ
    prior = f.shift()
    prior.loc[idx[0]] = f.loc[idx[0]]  # no holdings at inception
    return f, idx, select(op), select(f), select(prior), audit
