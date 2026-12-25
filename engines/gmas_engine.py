"""V1.4 pure close-of-session features and allocation. Rates in percentage points."""
import math

import numpy as np
import pandas as pd

ASSETS = ('QLD', 'QQQM', 'BRK.B', 'IAU', 'BOXX')


def features(frame, sessions, *, historical=False):
    """Caller supplies expected exchange sessions, including the requested T."""
    if not frame.index.is_unique or not sessions.is_monotonic_increasing or not sessions.is_unique:
        raise ValueError('duplicate or unordered session')
    f = frame.reindex(sessions).replace([np.inf, -np.inf], np.nan)
    for name in f.columns.difference(['TNX', 'IRX']):
        f[name] = f[name].where(f[name] > 0)
    out = pd.DataFrame(index=sessions)
    rf = out['rf'] = f.IRX.rolling(126).sum()/25200
    for key, name in [('q','QQQ'), ('b','BRK-B'), ('g','IAU')]:
        x = out[key] = f[name]
        for n in (50, 200):
            out[key+str(n)] = x.rolling(n).mean()
        out[key+'ex'] = x.pct_change(126, fill_method=None)-rf
    out['q20'] = f.QQQ.rolling(20).mean()
    out['rv'] = f.QQQ.pct_change(fill_method=None).rolling(20).std()*math.sqrt(252)
    out['vxn'], out['vix'], out['move'] = f.VXN, f.VIX, f.MOVE
    out['v15'] = f.VXN.rolling(15).mean()
    out['peak'] = f.VXN.rolling(15).max()
    out['v10'] = f.VXN.pct_change(10, fill_method=None)
    out['ts'] = (f.VIX/f.VIX3M).rolling(5).mean()
    out['d'] = f.TNX.diff(63)
    for a, b in [('XLY','XLP'), ('SMH','QQQ'), ('RSP','SPY')]:
        ratio = f[a]/f[b]
        out[a] = ratio - ratio.rolling(100).mean()
    def credit(name):
        c = f[name]/f.IEF
        return pd.DataFrame(dict(c=c, c100=c.rolling(100).mean(),
                                 c20=c.pct_change(20, fill_method=None),
                                 c63=c.pct_change(63, fill_method=None)))
    h = credit('HYG')
    if historical:
        proxy = credit('LQD')
        age = np.arange(len(f)) - sessions.searchsorted(pd.Timestamp('2007-04-11'))
        for col, n in [('c',99), ('c100',99), ('c20',20), ('c63',63)]:
            h[col] = h[col].where(age >= n, proxy[col])
    return out.join(h)


def macro(x):
    healing = x.ts < .94 and x.v10 < -.05 and x.v15 <= 31
    shock = x.d > .50 and x.move > 105
    vol = 1 if x.ts < .99 and (x.v15 < 25 or healing) else (
        .5 if x.ts < 1.03 and x.v15 < 32 else 0)
    cred = .6*int(x.c > x.c100) + .4*int(x.c63 > -.01)
    rate = .2 if shock else (.6 if x.d > .35 or x.move > 118 else 1)
    breadth = .40*int(x.XLY > 0)+.35*int(x.SMH > 0)+.25*int(x.RSP > 0)
    # Scores are discrete integer hundredths. Avoid rounding market observations.
    score = (30*vol + 30*cred + 20*rate + 20*breadth)/100
    return dict(vol=vol, credit=cred, rate=rate, breadth=breadth, score=score,
                healing=bool(healing), shock=bool(shock))


def allocate(x, m, tradable):
    long = x.q > .985*x.q200
    mid = x.q > x.q50 and x.ts < .98 and x.c20 > -.005
    b = x.b > .98*x.b200 or (x.b > x.b50 and x.bex > 0)
    g = x.g > .98*x.g200 or (x.g > x.g50 and x.gex > .02)
    wash = x.peak >= 35 and x.vxn <= .86*x.peak and x.q > x.q20 and x.c20 > -.02
    a = x.vix > 35 and x.ts > 1.05 and x.c20 < -.025 and x.q < x.q50
    crisis_b = x.v15 > 38 and x.q < x.q200
    broken = ((x.q < .97*x.q200 and x.q < x.q50 and x.qex < 0)
              or (x.q < x.q200 and x.q50 < x.q200))
    bear = broken and (m['score'] < .58 or x.v15 > 28)
    safe = (tradable and (long or (mid and x.q > 1.01*x.q50))
            and ((x.v15 <= 25 and x.rv <= .24) or (m['healing'] and x.rv <= .28))
            and x.ts <= 1 and not m['shock'] and m['score'] >= .55)
    acute = (a or crisis_b) and not wash
    if acute:
        scenario = 'G4_acute'
        w = [0, 0, 0, 20 if g and x.g > x.g50 and x.vix < 48 else 0]
    elif bear and not mid and not wash:
        w = [0, 0, 38 if b and x.c63 > -.03 else 0, 35 if g else 0]
        scenario = 'G3_bear' if sum(w) else 'G4_all_bear'
    elif safe:
        scenario = 'G1_safe'
        brk, gold = 22 if b else 9.9, 18 if g else 6.3
        extra = .65*(40-brk-gold) if m['score'] >= .70 else 0
        w = [40, 20+extra, brk, gold]
    elif m['shock']:
        scenario = 'G2_rate'
        w = [0, 38 if x.q > x.q200 else 20, 34 if b else 15, 23 if g else 0]
    else:
        scenario = 'G2_regular'
        w = [0, 62 if x.q > x.q50 or wash else 48, 22 if b else 10, 16 if g else 0]
    weights = [v/100 for v in w+[100-sum(w)]]
    if min(weights) < 0 or abs(sum(weights)-1) > 1e-9:
        raise ValueError('invalid allocation')
    switches = dict(long=long, mid=mid, brk=b, gold=g, washout=wash, crisis_a=a,
                    crisis_b=crisis_b, acute=acute, broken=broken, bear=bear, safe=safe,
                    acute_relief=(a or crisis_b) and wash, bear_mid=bear and mid,
                    bear_washout=bear and wash)
    return dict(gear=scenario[:2], scenario=scenario, weights=weights, macro=m,
                switches={k: bool(v) for k,v in switches.items()})


def signal(row, *, closed, current, tradable):
    missing = list(row.index[~np.isfinite(row)])
    if not closed or not current or missing:
        return dict(gear=None, missing=missing, closed=closed, current=current)
    return allocate(row, macro(row), tradable)
