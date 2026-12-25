"""Daily observations and XNYS session cuts, independent of the offline Lab."""
import hashlib
import json
import os
import tempfile
import threading
from functools import lru_cache
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from .gmas_engine import features, signal

NY = ZoneInfo('America/New_York')
UNIVERSE = tuple('QQQ BRK-B IAU ^VXN ^VIX ^VIX3M ^TNX ^MOVE ^IRX HYG IEF XLY XLP SMH RSP SPY QLD QQQM BOXX'.split())
LOCK = threading.RLock()
VERSION = 3


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, allow_nan=False).encode()).hexdigest()


def read(path, default):
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding='utf8'))


def write(path, data):
    raw = json.dumps(data, ensure_ascii=False, allow_nan=False)
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile('w', dir=path.parent, prefix='.gmas-', delete=False,
                                     encoding='utf8') as tmp:
        tmp.write(raw)
    os.replace(tmp.name, path)


@lru_cache(None)
def calendar():
    import exchange_calendars as xc
    return xc.get_calendar('XNYS', start='2005-01-01', end='2035-12-31')


def cuts(now):
    cal = calendar()
    today = pd.Timestamp(now.astimezone(NY).date())
    day = cal.date_to_session(today, direction='previous')
    intraday = cal.session_open(day) <= now < cal.session_close(day)
    if now < cal.session_open(day):
        day = cal.previous_session(day)
    end = day
    if intraday or cal.next_session(day).month == day.month:
        end = cal.date_to_session(day.replace(day=1)-pd.Timedelta(days=1),direction='previous')
    return day, bool(intraday), end


def yahoo(server, symbol, start, end):
    options = dict(start=start, end=end, auto_adjust=False, actions=False, timeout=10)
    with server._YFIN_HISTORY_FETCH_LOCK:
        symbol = server.market_symbol(symbol)
        ticker = server.yf.Ticker(server.yf_symbol(symbol))
        try:
            bars = ticker.history(**options)
            if bars.empty:
                raise LookupError
        except Exception:
            bars = server.yf.download(symbol, threads=False, progress=False, **options)
            if isinstance(bars.columns, pd.MultiIndex):
                bars = bars.xs(symbol, axis=1, level=1)
        meta = ticker.history_metadata
        return bars, meta.get('symbol'), meta.get('currency')


def normalize(result, symbol, last):
    frame, identity, currency = result
    if identity != symbol or currency != 'USD':
        raise ValueError('identity')
    frame = frame.copy()
    if frame.index.tz is not None:
        # Yahoo daily labels are exchange-local dates, including Chicago indices.
        frame.index = frame.index.tz_localize(None)
    if (not isinstance(frame.index,pd.DatetimeIndex) or frame.empty or not frame.index.is_unique or not frame.index.is_monotonic_increasing
            or frame.index[-1] > last or not frame.index.equals(frame.index.normalize())):
        raise ValueError('date')
    price = frame['Close']
    adj = price if symbol.startswith('^') else frame['Adj Close']
    valid = pd.DataFrame(dict(close=price,adj=adj)).dropna()
    if valid.empty or not np.isfinite(valid.values).all() or (valid<=0).any().any():
        raise ValueError('price')
    if symbol in ('^TNX','^IRX') and valid.close.max()>30:
        raise ValueError('rate')
    return {str(d.date()): [float(c),float(a)] for d,c,a in valid.itertuples()}


def fetch(directory, provider, now, force=False):
    with LOCK:
        day, provisional, end = cuts(now)
        cut = str(day.date())
        key = [VERSION,cut,provisional]
        path = directory/'gmas_market_cache.json'
        cache = read(path,{})
        if cache.get('version')!=VERSION:
            cache = {}
        age = now.timestamp()-cache.get('time',0)
        if not force and cache.get('key')==key and 'generation' in cache and 0<=age<600:
            return cache
        start = day-pd.Timedelta(days=480)
        if cache.get('key',[None,''])[1]>cut:
            cache={}
        data, errors = {}, {}
        for sym in UNIVERSE:
            old = cache.get('data',{}).get(sym,{})
            def pull(first):
                bars = provider(sym, str(first.date()), str((day+pd.Timedelta(days=1)).date()))
                return normalize(bars,sym,day)
            try:
                first = max(start, pd.Timestamp(max(old))-pd.Timedelta(days=10)) if old else start
                new = pull(first)
                # Corporate action adjustments and any overlapping revisions require a rebuild.
                if old and (not old.keys() & new.keys() or
                            any(old[d]!=new[d] for d in old.keys() & new.keys())):
                    first = start
                    new = pull(first)
                combined = {d:v for d,v in old.items() if str(start.date())<=d<str(first.date())}
                combined.update(new)
                if len(combined)<200 and sym in ('QQQ','IAU','BRK-B'):
                    combined = pull(day-pd.Timedelta(days=800))
                if cut not in combined:
                    errors[sym]='stale'
                data[sym]=combined
            except (KeyError, ValueError, TypeError):
                errors[sym]='invalid'
            except Exception:
                errors[sym]='partial'
        # Duplicate price histories are a common provider cross-symbol failure.
        seen = {}
        for sym, series in data.items():
            sample = tuple(x[0] for x in list(series.values())[-20:])
            if len(set(sample))>1 and sample in seen:
                errors[sym]=errors[seen[sample]]='invalid'
            seen[sample]=sym
        result = dict(key=key,version=VERSION,time=now.timestamp(),errors=errors,
                      generation=cache.get('generation',0)+1,
                      fetched_at=now.isoformat(),data=data)
        write(path,result)
        return result


def evaluate(directory, cache, day, provisional=False):
    date = str(day.date())
    idx = calendar().sessions_in_range(day-pd.Timedelta(days=400),day)[-200:]
    data = cache['data']
    errors = {s:r for s,r in cache['errors'].items() if r!='stale' or date==cache['key'][1]}
    dates = idx.strftime('%Y-%m-%d').tolist()
    frame = pd.DataFrame(index=idx)
    prices = {}
    for sym in UNIVERSE:
        bars = data.get(sym,{})
        if date not in bars:
            errors.setdefault(sym,'partial')
        frame[sym.lstrip('^')] = [bars.get(d,(None,np.nan))[1] for d in dates]
        if sym in ('QLD','QQQM','BRK-B','IAU','BOXX') and date in bars:
            prices['BRK.B' if sym=='BRK-B' else sym] = bars[date][0]
    windows = dict(QQQ=200,IAU=200,**{'BRK-B':200,'^VIX':5,'^VIX3M':5,'^VXN':15,
                                    '^IRX':126,'HYG':100,'IEF':100,'XLY':100,'XLP':100,
                                    'SMH':100,'RSP':100,'SPY':100})
    for sym,n in windows.items():
        if frame[sym.lstrip('^')].tail(n).isna().any():
            errors.setdefault(sym,'partial')
    if pd.isna(frame.TNX.iloc[-64]):
        errors.setdefault('^TNX','partial')
    token = fingerprint([VERSION,date,provisional,frame.to_json(double_precision=15),prices,errors])
    path = directory/'gmas_indicator_cache.json'
    store = read(path,{})
    if token not in store:
        row = features(frame,idx).iloc[-1]
        indicators = {k:float(v) for k,v in row.items() if np.isfinite(v)}
        candidate = signal(row,closed=True,current=not errors,tradable='QLD' in prices)
        status = next((s for s in ['invalid','stale','partial'] if s in errors.values()),
                      'provisional' if provisional else 'ready')
        if not candidate['gear'] and status=='ready':
            status='partial'
        store[token] = dict(monitor=candidate,indicators=indicators,prices=prices,
                            flags=candidate.get('switches',{}),fingerprint=token,
                            quality=dict(status=status,as_of=date,missing_symbols=sorted(errors),
                                         reasons=errors))
        write(path,dict(list(store.items())[-4:]))
    result = store[token]
    result['generation']=cache['generation']
    if result['quality']['status']=='stale':
        result['quality']['requested_as_of']=date
        result['quality']['as_of']=min(max(data[s]) for s,r in errors.items() if r=='stale')
    result['quality']['fetched_at']=cache['fetched_at']
    return result
