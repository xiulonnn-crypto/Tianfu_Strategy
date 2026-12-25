"""Account-level returns with exact synthetic closes across the migration."""
import pytest

from test_gmas_m2 import env, server, live, pd
from engines.gmas_public import sanitize
from engines.account_nav import money_return


@pytest.fixture
def crossed(env, monkeypatch):
    feed, c, path = env
    feed.now = pd.Timestamp('2027-01-05T22:00Z')
    days = ['2026-12-30','2026-12-31','2027-01-04','2027-01-05']
    live.write(server.FUND_FILE,[dict(date=days[0],amount=100),dict(date=days[2],amount=50)])
    live.write(server.TRADES_FILE,[dict(date=days[0],action='买入',symbol='QLD',shares=1,
                                        price=100,type='定投',commission=0),
                                   dict(date=days[3],action='卖出',symbol='QLD',shares=1,
                                        price=135,type='再平衡',commission=1)])
    def series(values):
        return pd.DataFrame(dict(Close=values),index=pd.to_datetime(days))
    hc = dict(QLD=series([100,110,121,135]), QQQ=series([200,202,204,206]))
    bc = {server.BENCHMARK_SYMBOL:series([100,103,105,105])}
    monkeypatch.setattr(server,'fetch_histories_with_bench',lambda *a:(hc,bc,days))
    monkeypatch.setattr(server,'get_risk_free_us1y_annual_decimal',lambda:.03)
    return c, hc


def test_link(crossed):
    c, _ = crossed
    full,old,new=[c.get('/api/returns-overview?era='+era).json for era in ('all','v131','gmas')]
    a,b,d=[x['cards']['since'] for x in (full,old,new)]
    assert b['pct']==pytest.approx(10)
    assert d['pct']==pytest.approx((1.1*184/171-1)*100)
    assert a['pct']==pytest.approx((1.1*(1+d['pct']/100)-1)*100)
    assert new['cards']['1d']['pct']==pytest.approx(13/171*100)
    assert d['usd']==24
    assert new['chart']['since']['dates']==['2026-12-31','2027-01-04','2027-01-05']
    assert new['chart']['since']['qqq'][-1]==pytest.approx(400/202)
    assert new['chart']['since']['my_mwrr'][-1]==d['mwr_pct']
    growth = 1+d['mwr_pct']/100
    assert 110*growth+50*growth**.2==pytest.approx(184)
    assert c.get('/api/monthly-returns?era=gmas').json['rows'][0]['months'][0]==pytest.approx(d['pct'])
    summary=c.get('/api/trade-summary?era=gmas').json
    assert summary['trade_count']==1 and summary['total_commission']==1
    assert summary['net_inflow']==50 and summary['cash_utilization_pct']==0
    assert c.get('/api/trade-summary?era=v131').json['cash_utilization_pct']==100


@pytest.mark.parametrize('route',['returns-overview','trade-summary','monthly-returns'])
def test_public(crossed,route):
    c,_=crossed
    raw=c.get('/api/'+route).json
    name=route+('-all' if route=='trade-summary' else '')+'.json'
    out=sanitize(name,dict(raw,note='PRIVATE'))
    assert out['m4'] is True and sanitize(name,out)==out
    assert 'note' not in out and 'net_inflow' not in out and 'total_commission' not in out
    if 'cards' in out:
        assert out['cards']['since']['usd'] is None


def test_cash(env):
    f,c,p=env
    assert c.get('/api/returns-overview?era=gmas').json['status']=='unavailable'
    raw=c.get('/api/returns-overview').json
    assert raw['cards']['since']['pct']==raw['cards']['since']['mwr_pct']==0
    assert c.get('/api/trade-summary').json['cash_utilization_pct']==0


def test_gap(crossed):
    c,hc=crossed
    hc['QLD'].iloc[1,0]=float('nan')
    assert c.get('/api/returns-overview').json['reason']=='missing_quote'


def test_no_unique_root():
    assert money_return([('2020-01-01',-100),('2021-01-01',230),('2022-01-01',-132)]) is None


def test_archive_locks_cutoff(env):
    _, c, directory = env
    live.write(directory/'gmas_v131_archive.json',dict(cutoff='2027-01-03'))
    before=server.MODEL_STATE_FILE.read_bytes()
    cfg=c.get('/api/gmas/settings').json
    result=c.post('/api/gmas/settings/update',json=dict(revision=cfg['revision'],v2_start_date='2027-01-05'))
    assert result.status_code==409 and result.json['error_code']=='boundary_locked'
    assert server.MODEL_STATE_FILE.read_bytes()==before


def test_alternating_flows():
    def rate(values):
        return money_return([(f'2026-01-0{i}',v) for i,v in enumerate(values,1)])
    assert rate([-100,99,-100,99]) == pytest.approx(-2.9701)
    assert rate([-100,101,-100,101]) == pytest.approx(3.0301)
    assert rate([-100,100,-100,100]) == pytest.approx(0)
    # Positive daily roots 0.5, 1 and 2
    assert rate([-2,7,-7,2]) is None


def test_cross_era_berkshire_alias(crossed):
    c,hc = crossed
    rows=server.get_trades()
    rows[0]['symbol']='BRK-B'
    rows[1]['symbol']='BRK.B'
    live.write(server.TRADES_FILE,rows)
    before=server.TRADES_FILE.read_bytes()
    hc['BRK.B']=hc['BRK-B']=hc.pop('QLD')
    new=c.get('/api/returns-overview?era=gmas').json
    assert new['cards']['since']['pct']==pytest.approx((1.1*184/171-1)*100)
    assert server.TRADES_FILE.read_bytes()==before
    assert not server.compute_cost_basis(server.valuation_rows(rows))
    assert not [r for r in c.get('/api/allocation').json['rows'] if not r.get('is_pure_cash')]


def test_review_amounts_are_local_only(crossed):
    client, _ = crossed
    review = client.get('/api/gmas/review?period=all').get_json()
    assert (review['nav'], review['net_flow'], review['pnl']) == (184, 50, 24)
    public = sanitize('gmas-review-all.json', review)
    assert not {'nav', 'net_flow', 'pnl'} & public.keys()
    overview = client.get('/api/returns-overview?era=gmas').get_json()
    assert not {'nav', 'net_flow'} & overview['cards']['since'].keys()
    assert review['real_twr'] == overview['cards']['since']['pct']
