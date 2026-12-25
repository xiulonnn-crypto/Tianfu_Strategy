"""Synthetic batches only. Git reads are simulated, no commits or network."""
import copy
import json
import pytest
from engines import public_gate as gate
from test_gmas_m2 import compute, env, pd
from test_m5_cloud import inputs


def test_cost_and_note_projection():
    row = dict(symbol='QQQM', price=125, shares=234, amount=29250, pct=25,
               avg_cost=100, gain_pct=25, note='PRIVATE')
    allocation = compute.sanitize('allocation.json', dict(rows=[row]))
    assert allocation['rows'] == [dict(symbol='QQQM', price=125, shares=None, amount=None, pct=25)]
    assert compute.sanitize('fund-records.json', [dict(date='2026-01-12', note='PRIVATE', amount=10)]) == [
        dict(date='2026-01-12', amount=None)]
    assert row['avg_cost'] == 100 and row['shares'] == 234


def test_gate_and_rollback(env, monkeypatch):
    feed, _, directory = env
    feed.now = pd.Timestamp('2027-01-05T21:10Z')
    compute.main(inputs(directory))
    out = compute.OUTPUT_DIR
    original = {p.name:p.read_bytes() for p in out.iterdir()}
    gate.check_bytes(original)
    docs = {k:json.loads(v) for k,v in original.items()}
    for filename, value in [
        ('trades.json', [dict(symbol='QQQM', price=125, shares=234, commission=1)]),
        ('fund-records.json', [dict(date='2026-01-12', amount=None, note='PRIVATE')]),
        ('allocation.json', dict(rows=[dict(symbol='现金', is_pure_cash=True, avg_cost=123)])),
        ('gmas-signals.json', dict(docs['gmas-signals.json'], quality=dict(docs['gmas-signals.json']['quality'],note='PRIVATE'))),
        ('orphan.json', {}),
    ]:
        bad = copy.deepcopy(docs)
        bad[filename] = value
        bad['version.json']['batch'] = gate.digest({k:v for k,v in bad.items() if k!='version.json'})
        with pytest.raises(ValueError):
            gate.verify(bad)
    with pytest.raises(ValueError):
        gate.check_bytes(dict(original, **{'version.json': b'{"note":"PRIVATE","note":null}'}))
    with pytest.raises(ValueError):
        gate.check_bytes(dict(original, **{'trades.json': b'[{"price": 1}]'}))
    # Successful projection followed by a corrupt writer must never replace the last set.
    def corrupt(path, value):
        if path.name == 'trades.json':
            value = [dict(price=10, shares=123)]
        path.write_bytes(gate.serialized(value))
    monkeypatch.setattr(compute, 'write', corrupt)
    with pytest.raises(ValueError):
        compute.publish(docs, out, directory)
    assert {p.name:p.read_bytes() for p in out.iterdir()} == original

    # Real temporary index and tree objects, without any commit or remote.
    sandbox = directory/'synthetic'
    sandbox.mkdir()
    monkeypatch.chdir(sandbox)
    gate.git('init', '-q')
    target = sandbox/'data'/'computed'
    target.mkdir(parents=True)
    for name, raw in original.items():
        (target/name).write_bytes(raw)
    gate.git('add','data')
    tree = gate.git('write-tree').decode().strip()
    gate.check_git(tree)
    (target/'trades.json').write_text('[{"shares": 1}]')
    gate.check_git()  # untouched index
    gate.git('add','data')
    (target/'trades.json').write_bytes(original['trades.json'])
    with pytest.raises(ValueError):
        gate.check_git()  # clean working file cannot conceal a dirty index

    def git(*args):
        if args[0] == 'cat-file':
            return original[args[-1]]
        if args[0] == 'rev-list':
            return b'bad-intermediate\n'
        index = args[0] == 'ls-files'
        entries = [f"100644 {k} 0\tdata/computed/{k}" if index else
                   f"100644 blob {k}\tdata/computed/{k}" for k in original]
        if 'bad-intermediate' in args:
            entries.append('100644 blob private\tdata/trades.json')
        return '\0'.join(entries).encode()
    monkeypatch.setattr(gate, 'git', git)
    gate.check_git()
    gate.check_git('tip')
    with pytest.raises(ValueError, match='unexpected data entry'):
        gate.check_push('a'*40, 'b'*40)
