"""Local cutover rehearsal. env forbids sockets and redirects every account file."""
import pytest
from test_gmas_m2 import env, server, live, pd, reconcile
from test_m4_ledger import BUY
from test_m4_nav import crossed


def test_gate(env, monkeypatch):
    feed, c, root = env
    assert b'__acceptanceReadOnly=true' not in c.get('/').data
    monkeypatch.setitem(server.app.config,'GMAS_READ_ONLY',True)
    assert b'__acceptanceReadOnly=true' in c.get('/').data
    for rule in server.app.url_map.iter_rules():
        if 'POST' in rule.methods:
            assert c.post(rule.rule,json={}).json['error_code']=='read_only'
    assert c.get('/api/trades',headers={'Origin':'https://other.invalid'}).status_code==403
    assert not c.get('/api/gmas/signals').json['confirmed']
    assert not c.get('/api/gmas/rebalance').json['execution_allowed']
    assert not (root/'gmas_signal_history.json').exists()
    assert not (root/'gmas_batch.json').exists()


def test_states(crossed,env):
    f,c,root=env
    f.now=pd.Timestamp('2026-12-31T21:10Z')
    urls=['/api/returns-overview?era=gmas','/api/gmas/review']
    for url in urls:
        assert c.get(url).json['not_started']
    trades=live.read(server.TRADES_FILE,[])
    live.write(server.TRADES_FILE,[dict(trades[0],action='卖出')])
    for url in urls:
        assert not c.get(url).json.get('not_started')
    live.write(server.TRADES_FILE,trades[:1])
    f.now=pd.Timestamp('2027-01-04T21:10Z')
    r=c.get(urls[1]).json
    assert r['status']=='ready' and r['records']==r['snapshots']==[]
    assert r['nav']==171 and r['real_twr']==pytest.approx(10)


@pytest.mark.parametrize('path,row',[('trades',BUY),('fund-records',dict(date='2027-01-04',amount=35))])
def test_replay(env,path,row):
    _,c,_=env
    url='/api/'+path
    assert c.post(url,json=row).status_code==200
    before=c.get(url).json
    assert c.post(url,json=row).status_code==409
    assert c.get(url).json==before
    hdr={'X-Confirm-Duplicate':str(len(before))}
    assert c.post(url,json=row,headers=hdr).status_code==200
    assert c.post(url,json=row,headers=hdr).status_code==409


@pytest.mark.parametrize('file,path,row',[('TRADES_FILE','trades',BUY),
    ('FUND_FILE','fund-records',dict(date='2027-01-04',amount=20))])
def test_unreadable(env,file,path,row):
    _,c,_=env
    source=getattr(server,file)
    for broken in ('{','null','[{}]'):
        source.write_text(broken)
        for route in ('returns-overview?era=gmas','gmas/review','allocation',path):
            assert c.get('/api/'+route).status_code==422
        assert c.post('/api/'+path,json=row).status_code==422
        assert source.read_text()==broken


def test_invalid_weights(env):
    f,c,d=env
    f.now=pd.Timestamp('2027-01-04T13:00Z')
    assert reconcile(c,5000)['execution_allowed']
    path=d/'gmas_signal_history.json'
    book=live.read(path,{})
    book['entries'][-1]['weights']=[0,0,1,0,0]
    live.write(path,book)
    for route in ('signals','rebalance','signal-history'):
        assert c.get('/api/gmas/'+route).status_code==409


def test_empty_ledger(env):
    f,c,d=env
    live.write(server.FUND_FILE,[])
    assert c.get('/api/gmas/review').json['not_started']
    f.now=pd.Timestamp('2027-01-04T21:10Z')
    result=c.get('/api/gmas/review').json
    assert result['waiting_confirmation'] and result['real_twr'] is None


def test_historical_oversell(env):
    f,c,d=env
    f.now=pd.Timestamp('2027-01-04T13:00Z')
    sell=dict(date='2026-12-22',symbol='QLD',action='卖出',price=50,shares=1,commission=0,type='定投')
    live.write(server.TRADES_FILE,[dict(sell,date='2026-12-23',action='买入'),sell])
    result=c.get('/api/gmas/rebalance').json
    assert result['reason']=='negative_balance' and not result['execution_allowed']


def test_no_snapshot_negative_cash(env):
    f,c,d=env
    f.now=pd.Timestamp('2026-12-24T21:10Z')
    live.write(server.FUND_FILE,[dict(date='2026-12-20',amount=-1)])
    p=c.get('/api/gmas/rebalance').json
    assert p['reason']=='negative_balance' and not p['execution_allowed']
    assert not p['buy_orders'] and not p['sell_orders']
