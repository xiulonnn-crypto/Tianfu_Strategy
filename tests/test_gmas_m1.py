import json
import os
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from engines.gmas_engine import allocate, features, macro, signal
from engines.gmas_market import observations
from engines.gmas_rebalance import decide, execute

ROOT = Path(__file__).resolve().parents[1]


def sample(**kw):
    x = dict(q=101,q20=100,q50=100,q200=100,qex=.01,b=101,b50=100,b200=100,bex=0,
             g=101,g50=100,g200=100,gex=0,vix=20,vxn=20,v15=20,peak=20,rv=.20,
             ts=.95,c=1,c100=.98,c20=0,c63=0,v10=0,d=0,move=90,XLY=1,SMH=1,RSP=1)
    return pd.Series({**x,**kw})


def run(score=.8,**kw):
    x = sample(**kw)
    r = allocate(x,{**macro(x),'score':score},True)
    assert min(r['weights'])>=0 and abs(sum(r['weights'])-1)<1e-9
    assert r['weights'][0] in (0,.4)
    return r


@pytest.mark.parametrize('b,g,low,high',[
    (101,101,20,20),(90,101,20,27.865),(101,90,20,27.605),(90,90,20,35.47)])
def test_g1(b,g,low,high):
    for score,q in [(.699999,low),(.7,high),(.700001,high)]:
        w = [40,q,22 if b>100 else 9.9,18 if g>100 else 6.3]
        assert run(score,b=b,g=g)['weights']==pytest.approx(np.array(w+[100-sum(w)])/100)


@pytest.mark.parametrize('delta',[-1e-6,0,1e-6])
def test_edges(delta):
    x = sample(v15=25+delta)
    assert macro(x)['vol']==(1 if delta<0 else .5)
    for args in [dict(v15=25+delta),dict(rv=.24+delta),dict(ts=1+delta),
                 dict(v15=29,ts=.90,v10=-.1,rv=.28+delta)]:
        assert (run(**args)['gear']=='G1')==(delta<=0)
    assert (run(.55+delta)['gear']=='G1')==(delta>=0)
    assert (run(.58+delta,q=90,q50=95)['gear']=='G3')==(delta<0)
    assert macro(sample(d=.5+delta,move=110))['shock']==(delta>0)
    assert macro(sample(d=.6,move=105+delta))['shock']==(delta>0)
    assert (run(vix=48+delta,v15=39,q=90,g=99,g50=97)['weights'][3]>0)==(delta<0)
    assert (run(.4,q=90,q50=95,c63=-.03+delta)['weights'][2]>0)==(delta>0)


def test_priority():
    wash = dict(peak=35,vxn=25)
    assert run(**wash)['gear']=='G1'
    assert run(**wash,q50=105,rv=.32)['weights'][1]==.62
    assert run(q=98,q50=97,v15=39)['gear']=='G4'
    assert run(q=98,q50=97,v15=39,q20=95,**wash)['gear']=='G2'
    assert run(d=.6,move=110)['weights']==pytest.approx([0,.38,.34,.23,.05])
    assert run(d=.6,move=110,q=99,b=90,g=90)['weights']==pytest.approx([0,.2,.15,0,.65])
    assert run(q=99,b=90,g=90,rv=.30)['weights']==pytest.approx([0,.48,.1,0,.42])
    for b,g in [(90,90),(101,90),(90,101),(101,101)]:
        r = run(.4,q=90,q50=95,b=b,g=g)
        assert r['weights'][2:4]==[.38 if b>100 else 0,.35 if g>100 else 0]
        assert r['gear']==('G4' if b==g==90 else 'G3')


def test_drift_and_execution():
    w = np.array([.4,.2,.22,.18,0])
    p = np.ones(5)
    for n,reason in [(3999,'hold'),(4000,'drift')]:
        q = np.array([40000+n,20000-n,22000,18000,0])
        assert decide(q,0,p,w,'G1','G1')[0]==reason
    q = np.array([40,19,20,18,0])
    assert decide(q,3,p,w,'G1','G2')[0]=='gear_change'
    assert decide(q,3,p,w,'G1','G1',2)[0]=='cash_fill'
    held,cash,sold,bought = execute(q,3,p,w,'cash_fill',2)
    assert list(held)==[40,19,21,18,0] and cash==pytest.approx(1.9995)
    assert sold==0 and bought==1
    with pytest.raises(ValueError):
        decide(q,3,p,w,'G1','G1',4)


def test_static():
    files = {k:json.loads((ROOT/f'data/backtest/gmas-20y-{k}.json').read_text())
             for k in ['nav','weights','signals','trades','summary']}
    for doc in files.values():
        assert (doc['strategy'],doc['start'],doc['end'])==('GMAS-family-V1.4','2006-06-21','2026-10-29')
    for key in ['data','recurring']:
        nav,weights,signals,trades = (files[k][key] for k in ['nav','weights','signals','trades'])
        summary = files['summary']['data']
        if key=='recurring':
            summary=summary[key]
        dates = [r['date'] for r in nav]
        assert len(dates)==len(set(dates))==5122 and dates==sorted(dates)
        assert dates[0]==doc['start'] and dates[-1]==doc['end']
        ends = [a for a,b in zip(dates,dates[1:]) if a[:7]!=b[:7]]
        assert ends==[s['date'] for s in signals]==[w['date'] for w in weights]
        assert len(ends)==244 and len(summary['skipped'])==20
        for s,w in zip(signals,weights):
            assert sum(w['actual'])+w['cash']==pytest.approx(1)
            if s['gear']:
                assert s['drift']==pytest.approx(abs(np.array(s['weights'])-w['actual']).sum())
        x=np.array([r['nav'] for r in nav])
        assert x[-1]==summary['metrics']['multiple']
        assert min(x/np.maximum.accumulate(x)-1)==pytest.approx(summary['metrics']['max_drawdown'])
        assert len(trades)==summary['trades']
        for t in trades:
            assert dates[dates.index(t['signal'])+1]==t['date']
            assert t['signal'] not in summary['skipped']
            assert t['fee']==pytest.approx(.0005*(t['sell']+t['buy']))


@pytest.mark.skipif('GMAS_LAB' not in os.environ,reason='offline Lab path required')
def test_snapshot():
    f,_ = observations(Path(os.environ['GMAS_LAB']),'2026-12-18')
    x = features(f,f.index)
    r = x.iloc[-1]
    assert [round(r[k],n) for k,n in [('q',2),('q20',2),('q50',4),('q200',4),('vxn',2),
            ('v15',4),('peak',2),('ts',6),('c',6),('c100',6),('d',3),('move',2)]]==[
            677.90,648.34,678.133,686.3508,23.53,29.5227,34.14,.943644,.836064,.847114,.016,87.04]
    assert [round(r[k]*100,4) for k in ['rv','c20','c63','qex']]==[44.3098,-.4156,-2.5129,-10.0041]
    assert macro(r)['score']==.4
    args=dict(closed=True,current=True,tradable=True)
    assert signal(r,**args)['gear'] is None
    r=r.copy()
    r[['b','b50','b200','bex']]=[101,100,100,0]
    assert signal(r,**args)['weights']==[0,0,.38,0,.62]
    for key in ['closed','current']:
        assert signal(r,**{**args,key:False})['gear'] is None
    t=pd.Timestamp('2025-09-30')
    pd.testing.assert_series_equal(features(f.loc[:t],f.loc[:t].index).iloc[-1],x.loc[t])
    assert signal(features(f.drop(t),f.index).loc[t],**args)['gear'] is None


def test_active_cap_after_fees():
    w = np.array([.4,.2,.22,.18,0])
    p = np.full(5,100.)
    for q,cash in [(np.zeros(5),100000.),(np.array([0,0,0,0,1000]),0.)]:
        held,left,sold,bought = execute(q,cash,p,w,'initial_transition',0)
        assert held[0]==399
        assert held[0]*p[0] <= .4*(held@p+left)
        assert held@p+left==pytest.approx(100000-(sold+bought)*.0005)
