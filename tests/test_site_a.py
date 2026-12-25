"""Version A uses legacy live endpoints and a separate simulation bundle."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_no_live_gmas_dependency():
    js = (ROOT / 'js/main.js').read_text()
    for path in ('/api/gmas/', '/api/archive/', '?era=', 'gmas-settings.json'):
        assert path not in js
    for path in ('signals', 'allocation', 'strategy-review', 'returns-overview', 'trades'):
        assert '/api/' + path in js
    assert 'GMAS 未启用' in (ROOT / 'index.html').read_text()


def test_simulation_bundle():
    def load(name):
        return json.loads((ROOT / f'data/backtest/gmas-20y-{name}.json').read_text())

    summary = load('summary')
    for mode in ('data', 'recurring'):
        nav, signals, weights, trades = (load(name)[mode] for name in
                                         ('nav', 'signals', 'weights', 'trades'))
        assert nav and signals and trades
        assert {r['date'] for r in signals} <= {r['date'] for r in weights}
        assert all(len(r['actual']) == len(summary['data']['assets']) for r in weights)
        assert all('nav' in r for r in nav)
