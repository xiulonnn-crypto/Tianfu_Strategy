"""GMAS-018. Offline drill on isolated files only. No live account or service."""
from hashlib import sha256
from math import ceil
from shutil import copytree
from time import perf_counter

import pytest

from engines.gmas_engine import ASSETS
from engines.gmas_orders import ledger
from test_gmas_m2 import env, live, pd, reconcile, server
from test_m4_ledger import BUY


def manifest(directory):
    return {p.name: sha256(p.read_bytes()).digest()
            for p in directory.glob('*.json')}


def test_restore_after_fill(env, monkeypatch):
    feed, client, root = env
    feed.now = pd.Timestamp('2027-01-04T13:00Z')
    old = dict(date='2026-12-30', symbol='QQQM', price=100, action='买入',
               shares=1, commission=0, type='定投')
    live.write(server.TRADES_FILE, [old])
    signal = dict(date='2026-12-31', S=2, backfilled=False)
    live.write(server.SIGNAL_HISTORY_FILE, [signal])
    live.write(root/'gmas_v131_archive.json', dict(cutoff='2027-01-03', entries=[signal]))
    before = manifest(root)
    backup = copytree(root, root/'backup')
    assert manifest(backup) == before

    plan = reconcile(client, 5000)
    assert plan['execution_allowed']
    order = plan['buy_orders'][0]
    fill = dict(BUY, symbol=order['symbol'], price=order['price'], shares=1,
                batch_id=plan['batch_id'])
    assert client.post('/api/trades', json=fill).status_code == 200
    event = dict(batch_id=plan['batch_id'], status='partial', trade_refs=[1])
    assert client.post('/api/gmas/execution/update', json=event).status_code == 200
    current = manifest(root)

    # Simulate a broken migration in a third copy. Quarantine it, never repair in place.
    broken = copytree(backup, root/'broken')
    (broken/server.MODEL_STATE_FILE.name).write_text('{')
    assert manifest(broken) != before
    restored = copytree(backup, root/'restored')
    for path in root.glob('*.json'):
        source = live.read(path, None)
        target = restored/path.name
        if path in (server.TRADES_FILE, server.FUND_FILE):
            base = live.read(target, [])
            assert source[:len(base)] == base
            live.write(target, base + source[len(base):])
        elif path.name in ('model_state.json', 'gmas_signal_history.json', 'gmas_batch.json'):
            live.write(target, source)
    assert manifest(backup) == before

    # Reopen in compatibility mode: only query the ledger and frozen evidence.
    for name in ('TRADES_FILE', 'FUND_FILE', 'MODEL_STATE_FILE', 'SIGNAL_HISTORY_FILE',
                 'PRICE_CACHE_FILE', 'QUANTILE_CACHE_FILE'):
        monkeypatch.setattr(server, name, restored/getattr(server, name).name)
    monkeypatch.setattr(server, 'DATA_DIR', restored)
    frozen = manifest(restored)
    trades = client.get('/api/trades').json
    funds = client.get('/api/fund-records').json
    assert 'id' not in trades[0] and trades[1]['id'].startswith('t_')
    assert [{k:v for k,v in r.items() if k!='id'} for r in trades] == [old, fill]
    assert client.get('/api/archive/v131/signal-history').json['entries'] == [dict(signal, source='recorded')]
    snap = client.get('/api/gmas/signal-history').json['entries'][-1]
    assert snap['execution_status'] == 'partial'
    assert [e['trade_refs'] for e in snap['events']] == [[1]]
    assert snap['events'][0]['batch_id'] == fill['batch_id']
    assert live.read(server.MODEL_STATE_FILE, {})['unknown'] == 'PRIVATE'
    positions, cash = ledger(trades, funds, fill['date'])
    assert list(positions) == [sum(t['shares'] for t in trades if t['symbol'] == symbol)
                               for symbol in ASSETS]
    assert cash == pytest.approx(99900 - fill['price'] - fill['commission'])
    assert server.compute_pure_cash_position(trades, funds) == pytest.approx(cash, abs=.0051)
    assert manifest(restored) == frozen
    assert all(current[k] == v for k, v in frozen.items())
    # Resume GMAS after reconciliation checks. Retry cannot double-book the fill.
    assert client.post('/api/gmas/execution/update', json=event).status_code == 200
    assert not client.get('/api/gmas/rebalance').json['execution_allowed']
    assert client.get('/api/trades').json == trades
    assert client.get('/api/gmas/signal-history').json['entries'][-1] == snap
    assert manifest(root) == current


def test_offline_latency(env):
    feed, client, _ = env
    feed.now = pd.Timestamp('2027-01-04T13:00Z')
    start = perf_counter()
    assert client.get('/api/gmas/signals').json['confirmed']
    print('mock cold signals ms', round((perf_counter()-start)*1000, 2))
    assert reconcile(client, 5000)['execution_allowed']
    calls = len(feed.calls)
    for route, key in [('signals', 'confirmed'), ('rebalance', 'execution_allowed')]:
        samples = []
        for _ in range(20):
            start = perf_counter()
            response = client.get('/api/gmas/' + route)
            samples.append((perf_counter()-start)*1000)
            assert response.status_code == 200 and response.json[key]
        print(route, 'n=20 P95 ms', round(sorted(samples)[ceil(.95*len(samples))-1], 2))
    assert len(feed.calls) == calls
