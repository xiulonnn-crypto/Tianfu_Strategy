import base64
import json
import pytest
from test_gmas_m2 import env, live, server, compute, pd, ROOT
from engines.cloud_inputs import FILES, digest


def inputs(directory):
    archive=dict(cutoff='2027-01-03',entries=[dict(date='2026-12-31',S=1,note='PRIVATE')],
                 signals=dict(date='2026-12-31',monthly_signal=dict(S=1,amount=98765)),
                 reserve=dict(count=2,pct=30,reserve_pool=98765),
                 review={k:dict(real_twr=10,details='PRIVATE') for k in ('all','1m','3m','1y','1y_roll')})
    live.write(directory/'gmas_v131_archive.json',archive)
    values={k:base64.b64encode((directory/n).read_bytes()).decode() for k,(n,_) in FILES.items()}
    return dict(values,GMAS_INPUT_DIGEST=digest(values))


def test_cloud(env):
    feed,c,d=env
    feed.now=pd.Timestamp("2027-01-05T21:10Z")
    secrets=inputs(d)
    compute.main(secrets.copy())
    out=compute.OUTPUT_DIR
    def batch():
        return {p.name:p.read_bytes() for p in out.iterdir()}
    first=batch()
    assert len(first)==len(list(compute.routes()))
    assert all(b'PRIVATE' not in raw and b'98765' not in raw for raw in first.values())
    assert not list(d.glob('.gmas-*'))
    assert not (d/'gmas_signal_history.json').exists()
    with pytest.raises(ValueError,match='generation'):
        compute.main(dict(secrets,TRADES_B64='W10K'))
    feed.fail['QQQ']='missing'
    with pytest.raises(ValueError):
        compute.main(secrets.copy())
    feed.fail.clear()
    assert batch()==first
    feed.now=pd.Timestamp('2027-02-01T21:10Z')
    compute.main(secrets.copy())
    second=batch()
    history='gmas-signal-history.json'
    rows=json.loads(second[history])['entries']
    assert [r['signal_month'] for r in rows]==['2026-12','2027-01']
    assert rows[:1]==json.loads(first[history])['entries']
    with pytest.raises(ValueError,match='missing prior month'):
        compute.check_months(rows[1:],'2027-01-04')
    assert second['version.json']!=first['version.json']
    assert second['archive-v131-signals.json']==first['archive-v131-signals.json']
    feed.revision=.05
    with pytest.raises(ValueError,match='conflict'):
        compute.main(secrets.copy())
    assert batch()==second
    # Roll back the public set as a unit, then restore the latest generation.
    for expected in (first,second):
        import tempfile
        with tempfile.TemporaryDirectory(dir=d) as work:
            compute.publish({k:json.loads(v) for k,v in expected.items()},out,type(d)(work))
        assert batch()==expected


@pytest.mark.parametrize('event',['push','workflow_dispatch','schedule'])
def test_workflow(tmp_path,event):
    import yaml
    import subprocess
    config=yaml.safe_load((ROOT/'.github/workflows/compute.yml').read_text())
    assert event in config[True]
    job=config['jobs']['compute']
    assert 'refs/heads/main' in job['if']
    assert 'cache:' not in str(job)
    step=job['steps'][-1]
    assert set(step['env'])==set(FILES)|{'GMAS_INPUT_DIGEST'}
    # Execute the actual shell with no Git binary, credentials or remote.
    for name,body in [('python3','case "$1" in -m) echo "$@" >> trace;; *) echo compute >> trace;; esac'),('git','''
echo "$@" >> trace
case "$1" in
  diff) case "$2" in --cached) exit 1;; esac;;
  push) if [ ! -e rejected ]; then : > rejected; exit 1; fi;;
esac
''')]:
        path=tmp_path/name
        path.write_text('#!/bin/sh\n'+body)
        path.chmod(0o700)
    result=subprocess.run(['/bin/bash','-e','-c',step['run']],cwd=tmp_path,
                          env={'PATH':str(tmp_path),'GITHUB_EVENT_NAME':event},
                          capture_output=True,check=True)
    trace=(tmp_path/'trace').read_text().splitlines()
    assert trace.count('compute')==2 and trace.count('add -A -- data/computed/')==2
    assert trace.count('-m engines.public_gate --index') == 2
    assert trace.index('add -A -- data/computed/') < trace.index('-m engines.public_gate --index') < trace.index('commit -qm chore: update computed data [skip ci]')
    assert trace.index('switch --detach FETCH_HEAD')<len(trace)-1-trace[::-1].index('compute')
    assert not result.stdout and not result.stderr


def test_monthly_parity(env):
    from engines.cloud_inputs import encode
    feed,client,d=env
    feed.now=pd.Timestamp('2027-01-05T21:10Z')
    inputs(d)
    state={'gmas':{'reconciliation':dict(day='2027-02-01',pending=False,available=100000.,
           ledger_version=live.fingerprint([[],live.read(server.FUND_FILE,[])]))}}
    live.write(server.MODEL_STATE_FILE,state)
    assert client.get('/api/gmas/signals').json['confirmed']
    compute.main(encode(d))
    state['gmas']['revision']=1
    live.write(server.MODEL_STATE_FILE,state)
    compute.main(encode(d))
    out=compute.OUTPUT_DIR
    assert live.read(out/'gmas-signals.json',{})['confirmed']['config_revision']==0
    feed.now=pd.Timestamp('2027-02-01T13:10Z')
    compute.main(encode(d))
    local=client.get('/api/gmas/rebalance').json
    assert local['decision']==live.read(out/'gmas-rebalance.json',{})['decision']=='drift'
    book=live.read(d/'gmas_signal_history.json',{})
    book['entries'][-1]['config_revision']=0
    live.write(d/'gmas_signal_history.json',book)
    with pytest.raises(ValueError,match='conflict'):
        compute.main(encode(d))


def test_invested_projection(env,monkeypatch):
    from test_m4_nav import crossed
    _,hc=crossed.__wrapped__(env,monkeypatch)
    live.write(server.TRADES_FILE,live.read(server.TRADES_FILE,[])[:1])
    monkeypatch.setattr(server,'_fetch_histories_raw',lambda *a:hc)
    monkeypatch.setattr(server,'sync_corp_actions_from_yfinance',lambda **k:{})
    compute.main(inputs(env[2]))
    out=compute.OUTPUT_DIR
    assert (out/'asset-analysis-QLD.json').is_file()
    row=next(r for r in live.read(out/'allocation.json',{})['rows'] if r['symbol']=='QLD')
    asset = live.read(out/'asset-analysis-QLD.json',{})
    assert 'avg_cost' not in row and 'gain_pct' not in row
    assert 'cost_series' not in asset and asset['metrics']['current_price']==135
    assert not {'avg_cost','yoc_pct','max_drawdown_pct'} & asset['metrics'].keys()
    assert row['pct']==73 and not {'effective_pct','target_pct','deviation_pct'} & row.keys()
    assert live.read(out/'gmas-signals.json',{})['confirmed']['weights'][0]==.4


def test_incomplete_period_rejected(env):
    from engines.cloud_inputs import encode
    feed, client, directory = env
    feed.now = pd.Timestamp('2027-01-05T21:10Z')
    inputs(directory)
    path = directory/'gmas_v131_archive.json'
    archive = live.read(path, {})
    assert client.get('/api/archive/v131/meta').json['complete']
    for period in archive['review']:
        partial = dict(archive, review=archive['review'].copy())
        del partial['review'][period]
        live.write(path, partial)
        assert not client.get('/api/archive/v131/meta').json['complete']
        with pytest.raises(ValueError, match='missing frozen archive'):
            encode(directory)
