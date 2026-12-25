"""Synthetic V1.4 execution, projections and read-only archive."""
import json

import numpy as np
import pytest

from test_gmas_m2 import env, server, live, pd, ROOT
from engines import m4_review as rev
from engines.gmas_public import sanitize


def publish(name, data):
    out = sanitize(name+'.json', data)
    assert sanitize(name+'.json', out) == out
    assert 'PRIVATE' not in json.dumps(out)
    return out


def test_frozen_archive(env):
    f, c, d = env
    f.now = pd.Timestamp('2027-01-08T21:10Z')
    archived = dict(cutoff='2027-01-03',entries=[
        dict(date='2027-01-04', S=88),dict(date='2026-12-29', S=2, backfilled=True),
        dict(date='2026-12-31', S=1, backfilled=False, note='PRIVATE')],
        signals=dict(date='2026-12-31',monthly_signal=dict(S=1, amount=98765)),
        reserve=dict(count=2,pct=30,reserve_pool=98765),
        review=dict(all=dict(real_twr=10,details='PRIVATE')))
    live.write(d/'gmas_v131_archive.json', archived)
    before = {p:p.read_bytes() for p in d.iterdir()}
    for path,alias in [('signals','signals'), ('signal-history','signal-history'), ('review','strategy-review')]:
        data=c.get('/api/archive/v131/'+path).json
        assert data==c.get('/api/'+alias).json
        pub=publish('archive-v131-'+path+('-all' if path=='review' else ''),data)
        assert '98765' not in json.dumps(pub)
        if path=='signal-history':
            assert [r['backfilled'] for r in pub['entries']]==[True,False]
        if path=='review':
            assert pub['real_twr']==10
    assert publish('archive-v131-reserve',c.get('/api/archive/v131/reserve').json)['pct']==30
    assert {p:p.read_bytes() for p in d.iterdir()}==before


def test_derived_archive(env):
    f,c,d=env
    live.write(server.SIGNAL_HISTORY_FILE,dict(entries=[dict(date='2026-12-31',M=2,source='recorded'),dict(date='2026-12-31',M=9,backfilled=True),dict(date='2027-01-04',M=3)]))
    assert c.get('/api/signals').json['monthly_signal']['M']==2
    assert publish('signal-history',c.get('/api/signal-history').json)['entries'][0]['source']=='recorded'
    assert c.get('/api/archive/v131/meta').json['source']=='derived'
    assert c.get('/api/archive/v131/reserve').json['count']==0


def test_execution(env,monkeypatch):
    f,c,d=env
    f.now=pd.Timestamp('2027-01-08T21:10Z')
    monkeypatch.setattr(rev,'_account',lambda *args:dict(real_twr=4))
    trades=[dict(symbol='QLD', action='买入', type=k, date='2027-01-04',price=10,shares=1,commission=.5)
            for k in ('定投','投弹','再平衡')]
    live.write(server.TRADES_FILE,trades)
    snap=dict(signal_month='2026-12',execution_date='2027-01-04',as_of='2026-12-31',
              gear='G1',previous_gear='G2',prices=dict.fromkeys(rev.ASSETS,10),weights=rev.GEARS['G1'])
    def review():
        live.write(d/'gmas_signal_history.json',dict(version=1, entries=[snap]))
        return c.get('/api/gmas/review').json
    assert review()['discipline_score'] is None
    snap['events']=[dict(batch_id='PRIVATE',status='completed',trade_refs=[2],evidence=live.fingerprint(trades[2:]))]
    data=review()
    assert data['discipline_score']==100 and data['unlinked']==2 and data['batches']==1
    assert data['fees']==1.5 and data['counts']=={'定投':1,'投弹':1,'再平衡':1}
    assert data['snapshots'][0]['reason']=='gear_change' and data['switches']==1
    assert not {'fees','records','snapshots'} & publish('gmas-review-all',data).keys()
    trades[2]['commission']=1
    live.write(server.TRADES_FILE,trades)
    assert review()['discipline_score'] is None


def test_stress(env):
    f,c,d=env
    assert c.get('/api/gmas/stress-test').json['status']=='unavailable'
    live.fetch(d,f,f.now)
    data=c.get('/api/gmas/stress-test').json
    assert data['status']=='ready'
    assert data==c.get('/api/gmas/stress-test').json
    assert data['percentiles']['current']['p05']==0
    assert len(publish('gmas-stress-test',data)['scenarios'])==7
    path=d/'gmas_market_cache.json'
    cache=live.read(path,{})
    f.now=pd.Timestamp('2027-01-04T21:10Z')
    assert c.get('/api/gmas/stress-test').json['status']=='unavailable'
    f.now=pd.Timestamp('2026-12-31T21:10Z')
    del cache['data']['QLD']
    live.write(path,cache)
    assert c.get('/api/gmas/stress-test').json['status']=='unavailable'


def test_compounding_and_joint_paths():
    ret=np.tile(np.array([.01,-.01,0,0,0]),(130,1))
    results=rev.stress([1,0,0,0,0],ret)
    assert results['scenarios']['科技下跌']['current']==pytest.approx(100*(.94**8-1))
    assert results['percentiles']['current']['p50']==pytest.approx(100*(1.01**30-1))
    ret[:,0]=np.linspace(-.02,.02,len(ret))
    ret[:,1]=ret[:,0]
    a=rev.stress([1,0,0,0,0],ret)
    b=rev.stress([0,1,0,0,0],ret)
    assert a['percentiles']['current']==b['percentiles']['current']


def test_family_static():
    docs={key:json.loads((ROOT/f'data/backtest/gmas-20y-{key}.json').read_text())
          for key in ['summary','nav','signals','trades','weights']}
    data=docs['summary']['data']
    assert data['one_way_fee']==.0005 and data['audit']['qqqm'] and data['audit']['boxx']
    for key in ['data','recurring']:
        assert [r['date'] for r in docs['signals'][key]]==[r['date'] for r in docs['weights'][key]]
        assert all(t['fee']==pytest.approx(.0005*(t['buy']+t['sell'])) for t in docs['trades'][key])
        assert docs['nav'][key][0]['nav']==1
