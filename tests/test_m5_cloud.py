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
    assert 'actions/checkout@v7' in str(job['steps'])
    assert 'actions/setup-python@v7' in str(job['steps'])
    assert job.get('timeout-minutes') == 10
    result=subprocess.run(['/bin/bash','-e','-c',step['run']],cwd=tmp_path,
                          env={'PATH':str(tmp_path),'GITHUB_EVENT_NAME':event},
                          capture_output=True,check=True)
    trace=(tmp_path/'trace').read_text().splitlines()
    assert trace.count('compute')==2 and trace.count('add -A -- data/computed/')==2
    assert trace.count('-m engines.public_gate --index') == 2
    assert trace.index('add -A -- data/computed/') < trace.index('-m engines.public_gate --index') < trace.index('commit -qm chore: update computed data [skip ci]')
    assert trace.index('switch --detach FETCH_HEAD')<len(trace)-1-trace[::-1].index('compute')
    assert not result.stdout and not result.stderr
    # Verify sanitized rejection line passes through while arbitrary stderr text is blocked.
    bad_py = tmp_path / 'python3'
    bad_py.write_text('#!/bin/sh\necho "SECRET_LEAK_99999" >&2\necho "BATCH_REJECTED:market_incomplete:partial:QQQ,^MOVE" >&2\nexit 1\n')
    bad_py.chmod(0o700)
    fail = subprocess.run(['/bin/bash','-e','-c',step['run']],cwd=tmp_path,
                          env={'PATH':str(tmp_path),'GITHUB_EVENT_NAME':event},
                          capture_output=True,text=True)
    assert fail.returncode == 1
    assert 'BATCH_REJECTED:market_incomplete:partial:QQQ,^MOVE' in fail.stdout
    assert 'SECRET_LEAK' not in fail.stdout + fail.stderr
    bad_py.write_text('#!/bin/sh\necho "BATCH_REJECTED:PRIVATE_VALUE_12345" >&2\nexit 1\n')
    fail2 = subprocess.run(['/bin/bash','-e','-c',step['run']],cwd=tmp_path,
                           env={'PATH':str(tmp_path),'GITHUB_EVENT_NAME':event},
                           capture_output=True,text=True)
    assert fail2.returncode == 1
    assert 'PRIVATE_VALUE' not in fail2.stdout + fail2.stderr
    assert 'Batch rejected.' in fail2.stdout
    for allowed_code in (
        'BATCH_REJECTED:endpoint_failed:asset-analysis-BRK.B.json',
        'BATCH_REJECTED:missing_secret:unknown',
    ):
        bad_py.write_text('#!/bin/sh\necho "' + allowed_code + '" >&2\nexit 1\n')
        fail3 = subprocess.run(['/bin/bash','-e','-c',step['run']],cwd=tmp_path,
                               env={'PATH':str(tmp_path),'GITHUB_EVENT_NAME':event},
                               capture_output=True,text=True)
        assert fail3.returncode == 1 and allowed_code in fail3.stdout


def test_secret_codec_and_error_retry(env, monkeypatch):
    import gzip
    from engines import cloud_inputs
    feed, client, d = env
    feed.now = pd.Timestamp('2027-01-05T21:10Z')
    plain_secrets = inputs(d)
    assert cloud_inputs.decode(plain_secrets)['trades.json'] == (d / 'trades.json').read_bytes()

    # Force gz codec and verify compact compression + round-trip.
    gz_secrets = cloud_inputs.encode(d, now=feed.now.to_pydatetime(), codec='gz')
    assert all(gz_secrets[k].startswith(cloud_inputs.GZ_PREFIX) for k in FILES)
    decoded_gz = cloud_inputs.decode(gz_secrets)
    assert json.loads(decoded_gz['trades.json']) == json.loads((d / 'trades.json').read_bytes())

    # Auto mode switches to gz once compact plain base64 exceeds AUTO_GZ_THRESHOLD.
    big_trades = [{'date':'2026-10-01','symbol':'QQQM','action':'买入','price':100,'shares':1,'commission':0,'type':'定投','note':'x'*120} for _ in range(180)]
    live.write(d / 'trades.json', big_trades)
    auto_secrets = cloud_inputs.encode(d, now=feed.now.to_pydatetime(), codec='auto')
    assert auto_secrets['TRADES_B64'].startswith(cloud_inputs.GZ_PREFIX)
    assert len(auto_secrets['TRADES_B64']) < cloud_inputs.MAX_SECRET_LEN
    assert json.loads(cloud_inputs.decode(auto_secrets)['trades.json']) == big_trades

    # Reject malformed base64, corrupted gzip payload, trailing garbage, and oversized decompression.
    with pytest.raises(ValueError, match='invalid private input'):
        cloud_inputs.decode(dict(plain_secrets, TRADES_B64='!not-base64!'))
    bad = dict(gz_secrets, TRADES_B64='gz:' + base64.b64encode(b'not-gzip').decode())
    with pytest.raises(ValueError, match='invalid private input'):
        cloud_inputs.decode(bad)
    raw_gz = gzip.compress(b'[]', mtime=0) + b'tail'
    bad_tail = dict(gz_secrets, TRADES_B64='gz:' + base64.b64encode(raw_gz).decode())
    with pytest.raises(ValueError, match='invalid private input'):
        cloud_inputs.decode(bad_tail)
    monkeypatch.setattr(cloud_inputs, 'MAX_DECOMPRESSED_BYTES', 4)
    with pytest.raises(ValueError, match='invalid private input'):
        cloud_inputs.decode(dict(gz_secrets, TRADES_B64='gz:' + base64.b64encode(gzip.compress(b'[{"a":1}]', mtime=0)).decode()))

    # Sanitized error classification never leaks private exception text.
    assert compute.classify_error(ValueError('PRIVATE_AMOUNT_98765')) == 'unexpected:ValueError'
    assert compute.classify_error(ValueError('incomplete market: partial:QQQ,^MOVE,bad$sym')) == 'market_incomplete:partial:QQQ,^MOVE'
    assert compute.classify_error(ValueError('missing secret: TRADES_B64')) == 'missing_secret:TRADES_B64'

    # Transient retry invokes main twice with fresh dict copies; non-transient fails immediately.
    calls = []
    def flaky(arg):
        calls.append(dict(arg))
        arg.pop('TRADES_B64', None)
        if len(calls) == 1:
            raise ValueError('incomplete market: partial:QQQ')
    monkeypatch.setattr(compute, 'main', flaky)
    sleeps = []
    assert compute.run_cloud_cli(dict(gz_secrets), attempts=2, retry_delay=1, sleep_fn=sleeps.append) == 0
    assert len(calls) == 2 and sleeps == [1] and 'TRADES_B64' in calls[1]
    def permanent(arg):
        calls.append('perm')
        raise ValueError('frozen archive conflict')
    monkeypatch.setattr(compute, 'main', permanent)
    assert compute.run_cloud_cli(dict(gz_secrets), attempts=2, retry_delay=1, sleep_fn=sleeps.append) == 1
    assert calls.count('perm') == 1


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
