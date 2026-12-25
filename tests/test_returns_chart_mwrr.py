# -*- coding: utf-8 -*-
"""连续账户收益与冻结复盘分别核验。"""

from __future__ import annotations

import json
from unittest.mock import patch

import numpy as np
import pandas as pd
import pytest

import server


def _fake_hist(symbols, start_date, end_date):
    out = {}
    for s in symbols:
        ix = pd.date_range("2025-04-01", periods=80, freq="B")
        out[s] = pd.DataFrame(
            {"Close": np.linspace(100.0, 110.0, len(ix))},
            index=ix,
        )
    return out


TRADES_FIXTURE = [
    {"date": "2025-04-02", "symbol": "QQQM", "action": "买入", "type": "定投", "price": 100.0, "shares": 10, "commission": 0},
    {"date": "2025-04-10", "symbol": "QQQM", "action": "买入", "type": "定投", "price": 102.0, "shares": 5, "commission": 0},
]


@pytest.fixture
def client_mwrr_consistency():
    with patch.object(server, "_load_price_cache", return_value=None), \
         patch.object(server, "_save_price_cache"), \
         patch.object(server, "_fetch_histories_raw", side_effect=_fake_hist), \
         patch.object(server, "fetch_realtime_quote", return_value=None), \
         patch.object(server, "get_risk_free_us1y_annual_decimal", return_value=0.04), \
         patch.object(server, "get_trades", return_value=TRADES_FIXTURE), \
         patch.object(server, "get_fund_records", return_value=[dict(date="2025-04-02",amount=2000)]):
        with server.app.test_client() as c:
            yield c


def test_funded_returns_independent_of_frozen_review(client_mwrr_consistency, monkeypatch, tmp_path):
    from engines.gmas_live import write
    monkeypatch.setattr(server, "DATA_DIR", tmp_path)
    from datetime import datetime, timezone
    monkeypatch.setitem(server.app.config, "GMAS_CLOCK", lambda: datetime(2027, 1, 6, tzinfo=timezone.utc))
    monkeypatch.setattr(server, "MODEL_STATE_FILE", tmp_path/"state.json")
    write(tmp_path/"gmas_v131_archive.json", dict(cutoff="2027-01-03",
          review={"all": dict(excess_return=31), "1y_roll": dict(excess_return=12)}))
    client = client_mwrr_consistency
    over = client.get("/api/returns-overview").json
    ch = over["chart"]["since"]
    assert ch["my_mwrr"][-1] == over["cards"]["since"]["mwr_pct"]
    assert ch["my_mwrr"][-1] == pytest.approx(7)
    assert ch["dca"][-1] == pytest.approx(ch["bench"][-1])
    for period, expected in [("all",31), ("1y_roll",12)]:
        rev = client.get("/api/strategy-review?period="+period).json
        assert rev == client.get("/api/archive/v131/review?period="+period).json
        assert rev["excess_return"] == expected
        assert round(ch["my_mwrr"][-1]-ch["dca"][-1],2) != expected
