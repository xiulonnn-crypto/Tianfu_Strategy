# 独立验收附件 · 合成探针

以下为 Reviewer 在隔离目录使用的合成测试原文。仅依赖测试夹具，无真实流水。复跑时在隔离工程的 tests 目录按标题保存，命令见 [验收报告](CUTOVER_ACCEPTANCE.md)。重叠的早期诊断脚本不重复归档。

## cycle2.py

```python
from test_gmas_m2 import env,server,pd,reconcile,live
from test_m4_ledger import BUY
from engines.gmas_engine import ASSETS
import pytest

def test_cycle(env,monkeypatch):
 f,c,d=env
 f.now=pd.Timestamp('2026-12-31T21:10Z')
 s=c.get('/api/gmas/signals').json['confirmed']
 assert s['as_of']=='2026-12-31' and s['execution_date']=='2027-01-04'
 assert c.get('/api/gmas/rebalance').json['execution_allowed']==False
 f.now=pd.Timestamp('2027-01-04T13:00Z')
 p=reconcile(c,100000)
 assert p['execution_allowed']
 b=p['batch_id']
 rows=[dict(BUY,symbol=r['symbol'],price=r['price'],shares=r['quantity'],batch_id=b,rebalance_reason='initial_transition') for r in p['buy_orders']]
 event=dict(batch_id=b,status='completed',trade_refs=list(range(len(rows))))
 assert c.post('/api/gmas/execution/update',json=event).status_code>=400
 assert c.post('/api/trades',json=dict(rows=rows)).status_code==200
 assert c.post('/api/trades',json=dict(rows=rows)).status_code==409
 for _ in range(2):
  assert c.post('/api/gmas/execution/update',json=event).status_code==200
 assert len(c.get('/api/gmas/signal-history').json['entries'][-1]['events'])==1
 assert not c.get('/api/gmas/rebalance').json['execution_allowed']
 days=['2026-12-31','2027-01-04']
 def series(v):return pd.DataFrame(dict(Close=[v,v+1]),index=pd.to_datetime(days))
 prices={r['symbol']:r['price'] for r in rows}
 hc={k:series(prices.get(k,100)) for k in [*ASSETS,'QQQ']}
 bc={server.BENCHMARK_SYMBOL:series(100)}
 monkeypatch.setattr(server,'fetch_histories_with_bench',lambda *a:(hc,bc,days))
 monkeypatch.setattr(server,'get_risk_free_us1y_annual_decimal',lambda:.03)
 f.now=pd.Timestamp('2027-01-04T21:10Z')
 x=c.get('/api/allocation').json
 y=c.get('/api/returns-overview?era=gmas').json
 z=c.get('/api/gmas/review').json
 expected=100000+sum(r['shares']-r['commission'] for r in rows)
 assert x['total_value']==pytest.approx(expected,abs=.01)
 assert z['nav']==pytest.approx(expected)
 assert z['discipline_score']==100 and z['unlinked']==0 and z['batches']==1
 assert z['pnl']==pytest.approx(expected-100000,abs=.01)
 assert z['real_twr']==pytest.approx(y['cards']['since']['pct'])
 assert z['real_twr']==pytest.approx((expected/100000-1)*100)
 assert z['real_mwrr']==pytest.approx(z['real_twr'])
 assert len(z['records'])==len(rows)
 assert next(r['amount'] for r in x['rows'] if r['symbol']=='现金')==pytest.approx(100000-sum(r['shares']*r['price']+r['commission'] for r in rows),abs=.01)
 f.now=pd.Timestamp('2027-02-01T13:00Z')
 assert c.post('/api/fund-records',json=dict(date='2027-02-01',amount=5000)).status_code==200
 cfg=c.get('/api/gmas/settings').json
 assert c.post('/api/gmas/settings/update',json=dict(revision=cfg['revision'],cash_source='posted',linked_fund_ids=cfg['fund_refs'][-1:])).status_code==200
 p=reconcile(c,5000)
 assert p['decision']=='cash_fill' and p['execution_allowed'] and not p['sell_orders']
 if p.get('execution_allowed'):
  rows2=[dict(BUY,type='定投',symbol=r['symbol'],price=r['price'],shares=r['quantity'],batch_id=p['batch_id'],date='2027-02-01',signal_month='2027-01',rebalance_reason='cash_fill') for r in p['buy_orders']]
  assert 0<sum(r['shares']*r['price']+r['commission'] for r in rows2)<=5000
  assert c.post('/api/trades',json=dict(rows=rows2)).status_code==200
  event=dict(batch_id=p['batch_id'],status='completed',trade_refs=list(range(len(rows),len(rows)+len(rows2))))
  assert c.post('/api/gmas/execution/update',json=event).status_code==200
  f.now=pd.Timestamp('2027-02-01T21:10Z')

  days=['2026-12-31','2027-01-04','2027-01-29','2027-02-01']
  x1=x
  for x in (hc,bc):
   for k,v in x.items():
    x[k]=pd.DataFrame(dict(Close=[v.Close.iloc[0],v.Close.iloc[-1],v.Close.iloc[-1],v.Close.iloc[-1]]),index=pd.to_datetime(days))
  z2=c.get('/api/gmas/review').json
  assert z2['snapshots'][-1]['reason']=='cash_fill'
  assert z2['batches']==2 and z2['unlinked']==0
  before=next(r['amount'] for r in x1['rows'] if r['symbol']=='现金')
  x2=c.get('/api/allocation').json
  assert next(r['amount'] for r in x2['rows'] if r['symbol']=='现金')==pytest.approx(before+5000-sum(r['shares']*r['price']+r['commission'] for r in rows2),abs=.011)
  assert z2['nav']==pytest.approx(x2['total_value'],abs=.01)
  assert z2['real_twr']==pytest.approx(c.get('/api/returns-overview?era=gmas').json['cards']['since']['pct'])

```

## probe2.py

```python
from test_gmas_m2 import env,server,pd,reconcile,live
from test_m4_ledger import BUY
import pytest

def test_corrupt(env):
 f,c,d=env
 server.TRADES_FILE.write_text('{')
 for url in ('/api/returns-overview','/api/returns-overview?era=gmas','/api/gmas/review','/api/allocation'):
  x=c.get(url)
  assert x.status_code==422
 x=c.post('/api/trades',json=BUY)
 assert x.status_code==422 and server.TRADES_FILE.read_text()=='{'
def test_malformed_snapshot(env):
 f,c,d=env
 f.now=pd.Timestamp('2027-01-04T13:00Z')
 plan=reconcile(c,5000)
 path=d/'gmas_signal_history.json'
 book=live.read(path,{})
 snap=book['entries'][-1]
 snap['weights']=[0,0,1,0,0]
 live.write(path,book)
 x=c.get('/api/gmas/rebalance')
 assert x.status_code==409 and not x.json.get('execution_allowed')
def test_negative_history(env):
 f,c,d=env
 f.now=pd.Timestamp('2027-01-04T13:00Z')
 t=dict(date='2026-12-22',symbol='QLD',action='卖出',price=50,shares=1,commission=0,type='定投')
 live.write(server.TRADES_FILE,[t,dict(t,date='2026-12-23',action='买入')])
 p=reconcile(c,5000)
 assert not p.get('execution_allowed')

```

## projection_probe.py

```python
from test_gmas_m2 import env,server,pd,reconcile,live
from engines.gmas_history import validate_target
from engines.gmas_orders import Problem
import pytest

def test_projection_safety(env):
 f,c,d=env
 f.now=pd.Timestamp('2027-01-04T13:00Z')
 p=reconcile(c,10000)
 assert p['execution_allowed']
 path=d/'gmas_signal_history.json'
 book=live.read(path,{})
 row=book['entries'][-1]
 validate_target(row)
 projected={k:v for k,v in row.items() if k not in ('snapshot_id','prices')}
 projected['execution_status']='unknown'
 validate_target(projected)
 for change in [dict(weights=[0,0,1,0,0]),dict(execution_status='pending'),dict(events=[{}]),dict(snapshot_id=row['snapshot_id']),dict(prices={}),dict(gear='G4')]:
  with pytest.raises(Problem):
   validate_target(dict(projected,**change))
 book['entries'][-1]=projected
 live.write(path,book)
 for path in ('rebalance','rebalance/preview','execution/update'):
  r=c.get('/api/gmas/'+path) if path=='rebalance' else c.post('/api/gmas/'+path,json={'batch_id':p['batch_id'],'status':'completed'} if path=='execution/update' else {})
  assert r.status_code>=400 and not r.json.get('execution_allowed') and not r.json.get('buy_orders')
 assert not live.read(d/'gmas_signal_history.json',{})['entries'][-1]['events']

```
