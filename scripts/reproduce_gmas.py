"""Offline audit only. Execute pinned research functions, never module entrypoints."""
import ast
import hashlib
import json
from pathlib import Path
import sqlite3
import sys

import pandas as pd
import numpy as np

PINS = {
    'backtest_md_etf_strategy': 'd35585c59a843c02af3a1430eb12ff7240f628961be051d0c30c98a8495703e3',
    'eval_gmas': '1414b6fa303eed3fbf0f89bc418c4368121c8bd099ab32259b129b4bbb53902d',
    'fast_gmas_lab': '8c0ff481d7bf28d61e96f69e092d10fd4f214c441960a9ecf6ed5f811c9e33cc',
    'verify_gmas_complete': '9c86009671f00b543e3bc668ea782f2d5108ead1dd18c4a7b6f1481fd7188a7d',
    'extract_report_tables': 'afd1d99fb2598c3a8da9b7038d8a457ab9e44b2f8173e1fe5169491d21b00a4b',
}


class ReadOnly:
    @staticmethod
    def connect(path):
        return sqlite3.connect(path.resolve().as_uri() + '?mode=ro&immutable=1', uri=True)


def audit(source, root):
    ns = dict(ROOT=root, sqlite3=ReadOnly, pd=pd, np=np, Path=Path)
    for name, pin in PINS.items():
        raw = (source / (name + '.py')).read_bytes()
        if hashlib.sha256(raw).hexdigest() != pin:
            raise ValueError(name)
        tree = ast.parse(raw)
        tree.body = [x for x in tree.body if isinstance(x, ast.FunctionDef)]
        exec(compile(tree, name, 'exec'), ns)
    report = (source / 'report_metrics.json').read_bytes()
    if hashlib.sha256(report).hexdigest() != '9dbf20ee49e5733036597e73d24bb036d1a3ecd32722eb3e9bbdef63db17245a':
        raise ValueError('report')
    ref = json.loads(report)['summary_2006_2026']['GMAS_4G_MonthEnd']
    data = ns['load_unified_data']()
    w, flags, gears = ns['generate_gmas_4gear'](
        ns['build_features'](data), data['close'], '2006-06-21', '2026-10-29',
        cadence='monthly_only')
    idx = w.index
    ends = np.where(idx.month[:-1] != idx.month[1:])[0]
    check = np.zeros(len(idx), bool)
    check[0] = True
    last = 0
    for i in ends:
        if abs(w.iloc[i] - w.iloc[last]).sum() >= .08:
            check[i] = True
            last = i
    np.testing.assert_array_equal(check, flags)
    rf = data['irx_rf'].loc[idx]
    def run(weights, triggers):
        return ns['simulate_low_freq'](weights, triggers, data['open'], data['close'],
                                       rf, cost_bps=5, exec_mode='next_open')
    sim = run(w, flags)
    bm = w * 0
    bm['QQQ'] = 1
    metrics = sim['metrics']
    metrics.update(ns['extra_vs_benchmark'](sim['returns'], run(bm, np.arange(len(idx)) == 0)['returns'], rf))
    metrics = json.loads(json.dumps(metrics))
    print(json.dumps(dict(metrics=metrics, differences={k: v for k,v in ref.items() if metrics.get(k)!=v},
                          daily=gears.value_counts().to_dict(), monthly=gears.iloc[ends].value_counts().to_dict(),
                          flags=int(flags.sum()), flags_sha256=hashlib.sha256(flags.tobytes()).hexdigest()),
                     indent=2))


if __name__ == '__main__':
    audit(*map(Path, sys.argv[1:]))
