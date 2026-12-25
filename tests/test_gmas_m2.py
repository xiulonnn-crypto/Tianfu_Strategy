"""M2 runs exclusively with temp files, a synthetic daily provider and no sockets."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import socket

import numpy as np
import pandas as pd
import pytest

import server
import compute
from engines import gmas_live as live
from engines.gmas_history import DEFAULTS, history
from engines.gmas_orders import Problem, fresh_cash, legs, ledger
from engines.gmas_rebalance import decide
from engines.gmas_routes import routes

ROOT=Path(__file__).resolve().parents[1]


class Feed:
    def __init__(self):
        self.now=pd.Timestamp('2026-12-31T21:10Z')
        self.calls=[]
        self.fail={}
        self.revision=0

    def __call__(self,symbol,start,end):
        self.calls.append((symbol,start,end))
        idx=live.calendar().sessions_in_range(start,pd.Timestamp(end)-pd.Timedelta(days=1))
        base={'^VIX':18,'^VIX3M':21,'^VXN':24,'^MOVE':95,'^IRX':4,'^TNX':4.2}
        price=base.get(symbol,100+live.UNIVERSE.index(symbol))
        values=price+(idx-pd.Timestamp('2026-01-01')).days.to_numpy()*.0001
        bars=pd.DataFrame({'Close':values,'Adj Close':values*1.001},index=idx)
        how=self.fail.get(symbol)
        if how=='missing':
            raise OSError()
        if how=='gap':
            bars=bars.drop(idx[-50])
        if how=='late':
            bars=bars.iloc[:-1]
        if how=='adjustment':
            del bars['Adj Close']
        if how=='invalid':
            bars.iloc[-1,0]=-1
        if symbol=='QQQ':
            bars['Adj Close']*=1+self.revision
        return bars,'SPY' if how=='identity' else symbol,'CAD' if how=='currency' else 'USD'


@pytest.fixture
def env(tmp_path,monkeypatch):
    def offline(*a,**kw):
        pytest.fail('unexpected network')
    monkeypatch.setattr(socket.socket,'connect',offline)
    feed=Feed()
    monkeypatch.setattr(server,'DATA_DIR',tmp_path)
    for k in ('TRADES_FILE','FUND_FILE','MODEL_STATE_FILE','SIGNAL_HISTORY_FILE','PRICE_CACHE_FILE','QUANTILE_CACHE_FILE'):
        monkeypatch.setattr(server,k,tmp_path/getattr(server,k).name)
    monkeypatch.setattr(compute,'OUTPUT_DIR',tmp_path/'computed')
    live.write(server.FUND_FILE,[dict(id='ref',date='2026-12-20',amount=100000,note='PRIVATE')])
    live.write(server.TRADES_FILE,[])
    live.write(server.MODEL_STATE_FILE,{'unknown':'PRIVATE'})
    monkeypatch.setitem(server.app.config,'GMAS_PROVIDER',feed)
    monkeypatch.setitem(server.app.config,'GMAS_CLOCK',lambda:feed.now)
    monkeypatch.setitem(server.app.config,'GMAS_FOMC',{'2027-01-04'})
    return feed,server.app.test_client(),tmp_path


def test_calendar():
    for t,expected in [('2026-11-27T17:59Z',True),('2026-11-27T18:00Z',False),
                       ('2026-06-30T19:59Z',True),('2026-06-30T20:00Z',False),
                       ('2026-12-31T20:59Z',True),('2026-12-31T21:00Z',False)]:
        assert live.cuts(pd.Timestamp(t))[1]==expected
    assert str(live.cuts(pd.Timestamp('2027-01-01T21:00Z'))[0].date())=='2026-12-31'


def test_market(env,monkeypatch):
    feed,client,path=env
    def get(_):
        return live.fetch(path,feed,feed.now)
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(get,range(4)))
    assert [c[0] for c in feed.calls]==list(live.UNIVERSE)
    assert len(set(live.UNIVERSE))==19 and server.market_symbol('BRK.B')=='BRK-B'
    feed.now+=pd.Timedelta(minutes=11)
    feed.revision=.01
    get(0)
    assert len(feed.calls)==39 and feed.calls[20][1]==feed.calls[0][1]
    monkeypatch.setattr(live,'VERSION',2)
    get(0)
    assert len(feed.calls)==58
    assert feed.calls[-1][1]==feed.calls[0][1]


@pytest.mark.parametrize('sym,how,quality',[
    ('^MOVE','missing','partial'),('^VIX3M','missing','partial'),('QQQ','adjustment','invalid'),
    ('QQQM','late','stale'),('QLD','invalid','invalid'),('IAU','currency','invalid'),
    ('BRK-B','identity','invalid'),('^MOVE','gap','ready')])
def test_quality(env,sym,how,quality):
    f,c,p=env
    f.fail[sym]=how
    result=c.get('/api/gmas/signals').get_json()
    assert result['quality']['status']==quality
    assert bool(result['confirmed'])==(quality=='ready')
    if sym=='^MOVE':
        assert result['indicators']['q200']>0
    assert not c.get('/api/gmas/rebalance').get_json()['execution_allowed']


def test_history(env):
    f,c,p=env
    f.now=pd.Timestamp('2026-12-31T20:59Z')
    assert c.get('/api/gmas/signals').json['quality']['status']=='provisional'
    assert not history(p)['entries']
    f.now=pd.Timestamp('2027-01-04T13:10Z')
    s=c.get('/api/gmas/signals').json['confirmed']
    assert s['execution_date']=='2027-01-04' and s['defer_suggested']
    body={k:s[k] for k in ('signal_month','snapshot_id','revision')}
    for _ in range(2):
        assert c.post('/api/gmas/month-end/confirm',json=body).json['confirmed']==s
    f.revision=.01
    assert c.post('/api/gmas/month-end/confirm',json=body).status_code==409
    assert c.post('/api/gmas/month-end/confirm',json=dict(body,revise=True)).status_code==200
    book=history(p)
    assert len(book['entries'])==1 and book['revisions']==[s]
    f.now=pd.Timestamp('2027-01-06T12:00Z')
    assert c.get('/api/gmas/signals').json['review_required']


def reconcile(c,available,pending=False):
    output=c.get('/api/gmas/rebalance').json
    cfg=c.get('/api/gmas/settings').json
    r=dict(ledger_version=output['ledger_version'],pending=pending,available=available)
    assert c.post('/api/gmas/settings/update',json=dict(revision=cfg['revision'],reconciliation=r)).status_code==200
    return c.get('/api/gmas/rebalance').json


def test_orders(env):
    f,c,p=env
    f.now=pd.Timestamp('2027-01-04T13:00Z')
    assert not reconcile(c,5000,True)['execution_allowed']
    a=reconcile(c,5000)
    assert a['execution_allowed'] and a['buy_orders'] and a['cash_after']>=95000
    assert c.post('/api/gmas/settings/update',json={'revision':0}).status_code==409
    assert live.read(server.MODEL_STATE_FILE,{})['unknown']=='PRIVATE'
    assert c.post('/api/gmas/rebalance/preview',json={'new_cash':100}).status_code==422
    b=c.post('/api/gmas/rebalance/preview',json=dict(cash_source='simulated',new_cash=100)).json
    assert b['simulation'] and not b['execution_allowed'] and b['budget']==100100
    assert not live.read(server.TRADES_FILE,[])
    first=a['buy_orders'][0]
    live.write(server.TRADES_FILE,[dict(symbol=first['symbol'],date='2027-01-04',action='买入',
                                        shares=1,price=first['price'])])
    assert not c.get('/api/gmas/rebalance').json['execution_allowed']
    event=dict(batch_id=a['batch_id'],status='partial',trade_refs=[0])
    for _ in range(2):
        assert c.post('/api/gmas/execution/update',json=event).status_code==200
    assert len(history(p)['entries'][0]['events'])==1
    assert len(live.read(server.TRADES_FILE,[]))==1
    assert reconcile(c,3000)['batch_id']!=a['batch_id']


def test_defer(env):
    f,c,p=env
    f.now=pd.Timestamp('2027-01-04T13:00Z')
    a=reconcile(c,5000)
    r=c.post('/api/gmas/execution/update',json=dict(batch_id=a['batch_id'],status='deferred'))
    assert r.status_code==200
    f.now+=pd.Timedelta(days=1)
    b=reconcile(c,5000)
    assert b['snapshot_id']==a['snapshot_id'] and b['execution_allowed']


def test_limits():
    p=np.ones(5)
    w=np.array([.4,.2,.22,.18,0])
    for delta,expect in [(3999.5,'hold'),(4000,'drift'),(6000,'drift')]:
        q=np.array([40000+delta,20000-delta,22000,18000,0])
        assert decide(q,0,p,w,'G1','G1')[0]==expect
        assert decide(q,0,p,w,'G1','G2')[0]=='gear_change'
    q=np.array([1.,61,22,16,0])
    t=[0,.62,.22,.16,0]
    assert decide(q,0,p,t,'G2','G2')[0]=='exit'
    a=legs(q,0,p,t,'exit',0,0)
    assert a['sell_orders'][0]['quantity']==1 and not a['buy_orders']
    q[0]=.5
    assert legs(q,0,p,t,'exit',0,0)['fragments']==['QLD']
    for sym in ('OTHER','QLD'):
        with pytest.raises(Problem):
            ledger([dict(symbol=sym,date='2026-01-01',action='买入',price=100,shares=1)],[], '2027-01-01')
    with pytest.raises(ValueError):
        decide(np.zeros(5),0,p,w,'G1',None)


def test_funding():
    day='2027-01-04'
    funds=[dict(id=k,amount=10,date=day) for k in ['a','b']]
    assert fresh_cash(funds,[dict(fund_id='a',shares=1,price=4,commission=1)],['a','b'],day,{})==15
    with pytest.raises(Problem):
        fresh_cash(funds,[],['a','a'],day,{})
    a=legs(np.array([400,190,200,180,0]),30,np.ones(5),[.4,.2,.22,.18,0],'cash_fill',25,30)
    assert [x['symbol'] for x in a['buy_orders']]==['BRK.B','QQQM']
    assert not a['sell_orders'] and a['cash_after']>5


def test_privacy(env):
    f,c,p=env
    assert c.get('/data/trades.json').status_code==404
    assert c.get('/api/gmas/settings',headers={'Origin':'https://example.org'}).status_code==403
    assert c.post('/api/gmas/market/refresh',json={'scope':'daily'}).status_code==200
    for url,name in routes():
        if url.startswith('/api/gmas/'):
            r=c.get(url)
            assert r.status_code==200
            public=compute.sanitize(name,r.json)
            assert all(x not in json.dumps(public) for x in ('PRIVATE','batch_id','snapshot_id','buy_orders','ledger_version','reconciliation'))
    with pytest.raises(ValueError):
        compute.sanitize('other.json',{})
    with pytest.raises(ValueError):
        compute.sanitize('gmas-signals.json',{'monitor':{'weights':[1,{'x':'PRIVATE'}]}})
    assert 'PRIVATE' not in json.dumps(compute.sanitize('trades.json',[dict(note='PRIVATE',price=22,shares=33,commission=2)]))


def test_batch(env,monkeypatch):
    f,c,p=env
    original=server.FUND_FILE.read_bytes()
    out=compute.OUTPUT_DIR
    out.mkdir()
    (out/'orphan.json').write_text('PRIVATE')
    def sync():
        assert server.DATA_DIR!=p
        live.write(server.TRADES_FILE,[dict(symbol='QQQM',action='买入',shares=2,commission=1,
                                           date='2026-12-21',price=50,type='定投',note='PRIVATE')])
        return dict(ok=True)
    monkeypatch.setitem(server.app.view_functions,'api_corp_actions_sync',sync)
    def fixture(url):
        if url.startswith('/api/asset-analysis/'):
            return dict(metrics=dict(avg_cost=10,total_shares=321),note='PRIVATE')
        if url=='/api/allocation':
            return dict(rows=[dict(symbol='QQQM',shares=321),dict(symbol='现金',is_pure_cash=True)])
        if 'review' in url:
            return dict(period='all',suggestions=[{'text':'PRIVATE'}])
        if 'returns-overview' in url:
            return dict(cards={'since':dict(pct=1,usd=321)})
        if 'monthly-returns' in url:
            return dict(rows=[])
        if 'trade-summary' in url:
            return dict(trade_count=3)
        if url=='/api/stress-test':
            return dict(stress={'loss_pct':1})
        if url=='/api/signals':
            return dict(next_dingtou={'allocation':[{'symbol':'QQQM','amount':321}]})
        return dict(entries=[])
    with server.app.test_request_context():
        adapter=server.app.url_map.bind('localhost')
        for url,_ in list(routes())+[('/api/asset-analysis/QQQM',None)]:
            if url.startswith(('/api/gmas/','/api/archive/')) or url in ('/api/version','/api/trades','/api/fund-records'):
                continue
            endpoint=adapter.match(url.split('?')[0])[0]
            monkeypatch.setitem(server.app.view_functions,endpoint,lambda url=url,**kw:fixture(url))
    compute.main()
    assert len(list(out.glob('*.json')))==len(list(routes()))+1
    assert server.FUND_FILE.read_bytes()==original and server.TRADES_FILE.read_text()=='[]'
    assert all('PRIVATE' not in path.read_text() for path in out.iterdir())
    assert not (out/'orphan.json').exists()
    before={path.name:path.read_bytes() for path in out.iterdir()}
    monkeypatch.setitem(server.app.view_functions,'api_allocation',lambda:({},503))
    with pytest.raises(ValueError):
        compute.main()
    assert before=={path.name:path.read_bytes() for path in out.iterdir()}
    with pytest.raises(ValueError):
        compute.merge_history({'entries':[{'signal_month':'2026-12','gear':'G2'}]},
                              {'entries':[{'signal_month':'2026-12','gear':'G1'}]})


def test_static_mapper():
    # macOS JavaScriptCore evaluates the actual generated function, without Node.
    import ctypes as ct
    import sys
    if sys.platform!='darwin':
        pytest.skip('requires system JavaScriptCore')
    lib=ct.CDLL('/System/Library/Frameworks/JavaScriptCore.framework/JavaScriptCore')
    pointer=ct.c_void_p
    def function(name,ret,*args):
        fn=getattr(lib,name)
        fn.restype,fn.argtypes=ret,args
        return fn
    context=function('JSGlobalContextCreate',pointer,pointer)(None)
    source=(ROOT/'js/main.js').read_text()
    mapper=source[source.index('function _mapApiToStatic'):source.index('// 云端模式数据版本号')]
    cases=dict(routes())
    for sym in ('QLD','QQQM','BOXX','IAU','BRK.B'):
        cases['/api/asset-analysis/'+sym]='asset-analysis-'+sym+'.json'
    source="""function URLSearchParams(s){this.get=k=>s.split('&').map(x=>x.split('=')).find(x=>x[0]===k)?.[1];}
    """+mapper+"""
    Object.entries("""+json.dumps(cases)+""").every(([u,n])=>_mapApiToStatic(u)==='./data/computed/'+n)
    && !_mapApiToStatic('/api/asset-analysis/../x') && !_mapApiToStatic('/api/gmas/review?period=bad')"""
    script=function('JSStringCreateWithUTF8CString',pointer,ct.c_char_p)(source.encode())
    try:
        value=function('JSEvaluateScript',pointer,pointer,pointer,pointer,pointer,ct.c_int,pointer)(
            context,script,None,None,1,None)
        assert value and function('JSValueToBoolean',ct.c_bool,pointer,pointer)(context,value)
    finally:
        function('JSStringRelease',None,pointer)(script)
        function('JSGlobalContextRelease',None,pointer)(context)


def test_yahoo_fallback(env,monkeypatch):
    feed,_,_=env
    class Ticker:
        def __init__(self,key):
            assert key=='BRK-B'
            self.history_metadata=dict(symbol=key,currency='USD')
        def history(self,**kw):
            assert server._YFIN_HISTORY_FETCH_LOCK.locked() and not kw['auto_adjust']
            raise OSError()
    def download(key,**kw):
        assert key=='BRK-B' and not kw['threads'] and not kw['auto_adjust']
        return feed(key,kw['start'],kw['end'])[0]
    monkeypatch.setattr(server.yf,'Ticker',Ticker)
    monkeypatch.setattr(server.yf,'download',download)
    frame,symbol,currency=live.yahoo(server,'BRK.B','2026-01-01','2026-01-15')
    assert symbol=='BRK-B' and currency=='USD' and 'Adj Close' in frame


def test_proceeds_and_linked_cash(env):
    f,c,p=env
    f.now=pd.Timestamp('2027-01-04T13:00Z')
    trade=dict(date='2026-12-30',symbol='BOXX',price=100,shares=1000,action='买入')
    live.write(server.TRADES_FILE,[trade])
    order=reconcile(c,0)
    assert order['sell_orders'] and not order['buy_orders']
    units=order['sell_orders'][0]['quantity']
    assert 0<units<=1000
    live.write(server.TRADES_FILE,[trade,dict(trade,action='卖出',date='2027-01-04',shares=units/2)])
    assert c.post('/api/gmas/execution/update',json=dict(batch_id=order['batch_id'],status='partial',trade_refs=[1])).status_code==200
    assert not c.get('/api/gmas/rebalance').json['execution_allowed']
    new=reconcile(c,0)
    assert new['sell_orders'][0]['quantity']<=1000-units/2 and not new['buy_orders']
    assert c.post('/api/gmas/settings/update',json=dict(revision=2,cash_source='posted',linked_fund_ids=['ref','ref'])).status_code==422


@pytest.mark.parametrize('name,payload',[
    ('fund-records.json',[dict(date='123456789.00',amount=40)]),
    ('trades.json',[dict(date='2026-02-31')]),
    ('gmas-signals.json',{}),('gmas-signals.json',dict(confirmed={})),
    ('gmas-signals.json',dict(monitor=dict(weights=[1]))),
    ('gmas-rebalance.json',dict(decision='exit',threshold=.08,gear='G3',targets=[1])),
    ('gmas-signal-history.json',dict(entries=[{}],engine_version='GMAS-family-V1.4'))])
def test_reject_malformed(name,payload):
    with pytest.raises(ValueError):
        compute.sanitize(name,payload)


def test_more_fills(env):
    f,c,p=env
    f.now=pd.Timestamp('2027-01-04T13:00Z')
    assert c.get('/api/gmas/rebalance').json['block_reason']=='unreconciled'
    assert reconcile(c,5000,True)['block_reason']=='pending_orders'
    a=reconcile(c,5000)
    first=a['buy_orders'][0]
    t=dict(symbol=first['symbol'],date='2027-01-04',action='买入',shares=1,price=first['price'])
    for n in (1,2,3):
        live.write(server.TRADES_FILE,[t]*n)
        if n==3:
            assert c.post('/api/gmas/market/refresh',json={}).status_code==200
        r=c.post('/api/gmas/execution/update',json=dict(batch_id=a['batch_id'],status='partial',trade_refs=[n-1]))
        assert r.status_code==(409 if n==3 else 200)
    assert len(history(p)['entries'][0]['events'])==2
    f.now=pd.Timestamp('2027-01-05T02:00Z')
    assert c.get('/api/gmas/signals').json['review_required']
    assert not reconcile(c,3000)['execution_allowed']
    assert c.get('/api/gmas/rebalance').json['block_reason']=='window_missed'


@pytest.mark.parametrize('zone', ['America/Chicago', 'America/New_York'])
def test_exchange_daily_label(zone):
    dates = pd.DatetimeIndex(['2026-03-06','2026-03-09'], tz=zone)
    frame = pd.DataFrame(dict(Close=[15,16]), index=dates)
    last = pd.Timestamp('2026-03-09')
    assert live.normalize((frame,'^VIX','USD'),'^VIX',last) == {
        '2026-03-06':[15,15], '2026-03-09':[16,16]}
    frame.index += pd.Timedelta(hours=1)
    with pytest.raises(ValueError, match='date'):
        live.normalize((frame,'^VIX','USD'),'^VIX',last)
