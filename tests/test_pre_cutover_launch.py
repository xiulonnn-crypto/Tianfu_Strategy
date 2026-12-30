"""Pre-cutover cloud launch, one-way derived->frozen transition, and Option 1A freeze tests."""
import json

import pytest

from test_gmas_m2 import env, live, server, compute, pd, ROOT
from test_m5_cloud import inputs
from engines import cloud_inputs, public_gate
from scripts import freeze_v131_archive as freezer


def _write_recorded_history(directory):
    live.write(
        directory / "signal_history.json",
        {
            "version": 1,
            "entries": [
                {"date": "2026-06-15", "S": 0.45, "M": 1.0, "RR": 0.4, "K": 0.1, "R": 0.5, "vix": 18.0, "backfilled": True},
                {"date": "2026-12-23", "S": 0.42, "M": 1.11, "RR": 0.66, "K": 0.1, "R": 0.74, "vix": 15.2, "backfilled": False},
            ],
        },
    )


def test_pre_cutover_cloud_launch_and_one_way_freeze_transition(env):
    feed, client, directory = env
    _write_recorded_history(directory)

    # 1. Pre-cutover (2026-12-26): encode packs ONLY recorded entries (Option 1A) without creating archive file.
    day1 = pd.Timestamp("2026-12-26T21:10Z")
    feed.now = day1
    secrets_pre = cloud_inputs.encode(directory, now=day1.to_pydatetime())
    assert not (directory / "gmas_v131_archive.json").exists()
    decoded = cloud_inputs.decode(secrets_pre)
    provisional = json.loads(decoded["gmas_v131_archive.json"])
    assert provisional["provisional"] is True
    assert [r["date"] for r in provisional["entries"]] == ["2026-12-23"]
    assert all(r["source"] == "recorded" and not r.get("backfilled") for r in provisional["entries"])

    compute.main(secrets_pre.copy())
    out = compute.OUTPUT_DIR
    batch1 = {p.name: p.read_bytes() for p in out.iterdir()}
    public_gate.check_bytes(batch1)
    assert json.loads(batch1["archive-v131-meta.json"]) == {
        "cutoff": "2026-12-26",
        "complete": False,
        "m4": True,
        "status": "ready",
        "source": "derived",
    }
    sigs1 = json.loads(batch1["gmas-signals.json"])
    assert sigs1["confirmed"] is None
    assert sigs1["monitor"]["gear"] in ("G1", "G2", "G3", "G4")
    assert len(sigs1["monitor"]["weights"]) == 5
    assert json.loads(batch1["gmas-signal-history.json"])["entries"] == []
    assert [r["date"] for r in json.loads(batch1["archive-v131-signal-history.json"])["entries"]] == ["2026-12-23"]

    # 2. Next trading day before cutover (2026-12-29): archive-v131-* updates cleanly without frozen conflict.
    feed.now = pd.Timestamp("2026-12-29T21:10Z")
    compute.main(secrets_pre.copy())
    assert json.loads((out / "archive-v131-meta.json").read_bytes())["cutoff"] == "2026-12-29"

    # 3. Month-end close (2026-12-31 after close): first GMAS snapshot confirms automatically while still pre-cutover.
    feed.now = pd.Timestamp("2026-12-31T21:30Z")
    compute.main(secrets_pre.copy())
    sigs_me = json.loads((out / "gmas-signals.json").read_bytes())
    assert sigs_me["confirmed"]["signal_month"] == "2026-12"
    assert sigs_me["confirmed"]["execution_date"] == "2027-01-04"

    # 4. On or after v2_start_date (2027-01-04): provisional archive is unconditionally rejected.
    feed.now = pd.Timestamp("2027-01-04T21:10Z")
    with pytest.raises(ValueError, match="incomplete archive"):
        compute.main(secrets_pre.copy())
    with pytest.raises(ValueError, match="missing frozen archive"):
        cloud_inputs.encode(directory, now=feed.now.to_pydatetime())

    # 5. Official freeze on 2027-01-03: transitions derived -> frozen cleanly, then locks forever.
    feed.now = pd.Timestamp("2027-01-03T21:10Z")
    secrets_frozen = inputs(directory)
    compute.main(secrets_frozen.copy())
    meta_frozen = json.loads((out / "archive-v131-meta.json").read_bytes())
    assert meta_frozen["source"] == "frozen" and meta_frozen["complete"] is True

    # Downgrade back to derived (provisional) after frozen is blocked even before 2027-01-04.
    with pytest.raises(ValueError, match="frozen archive conflict"):
        compute.main(secrets_pre.copy())


def test_freeze_script_option_1a_builds_and_validates(env, monkeypatch):
    feed, client, directory = env
    # Include a newer reconstructed/backfilled entry to prove Option 1A excludes it from BOTH entries and signals.
    live.write(
        directory / "signal_history.json",
        {
            "version": 1,
            "entries": [
                {"date": "2026-06-15", "S": 0.45, "M": 1.0, "RR": 0.4, "K": 0.1, "R": 0.5, "vix": 18.0, "backfilled": True},
                {"date": "2026-12-23", "S": 0.42, "M": 1.11, "RR": 0.66, "K": 0.1, "R": 0.74, "vix": 15.2, "backfilled": False},
                {"date": "2026-12-30", "S": 0.99, "M": 2.0, "RR": 0.99, "K": 0.2, "R": 0.99, "vix": 35.0, "backfilled": False, "source": "reconstructed"},
                {"date": "2026-12-31", "S": 0.88, "M": 1.8, "RR": 0.88, "K": 0.2, "R": 0.88, "vix": 30.0, "backfilled": True},
            ],
        },
    )
    live.write(server.TRADES_FILE, [
        {"date": "2026-10-01", "symbol": "QQQM", "action": "买入", "price": 100.0, "shares": 10, "commission": 0.0, "type": "定投"},
        {"date": "2027-01-05", "symbol": "QQQM", "action": "买入", "price": 110.0, "shares": 5, "commission": 0.0, "type": "投弹"},
    ])
    live.write(server.FUND_FILE, [
        {"date": "2026-10-01", "amount": 2000.0, "note": "入金"},
        {"date": "2027-01-05", "amount": 5000.0, "note": "入金"},
    ])
    # Provide deterministic offline histories for account_nav review periods.
    dates = pd.bdate_range("2026-09-01", "2026-12-31").strftime("%Y-%m-%d").tolist()
    df = pd.DataFrame({"Close": [100.0 + i * 0.2 for i in range(len(dates))]}, index=pd.to_datetime(dates))
    hc = {s: df for s in ("QQQM", "QQQ", "QLD", "IAU", "BOXX", "BRK.B")}
    monkeypatch.setattr(server, "fetch_histories_with_bench", lambda *a, **kw: (hc, {"QQQ": df, "BRK.B": df, "IAU": df}, dates))
    monkeypatch.setattr(server, "get_risk_free_us1y_annual_decimal", lambda: 0.04)

    # Mismatched --cutoff must be rejected.
    with pytest.raises(ValueError, match="v2_start_date - 1 day"):
        freezer.build_archive(server, cutoff="2026-12-31")

    archive = freezer.build_archive(server)
    assert archive["cutoff"] == "2027-01-03"
    assert [r["date"] for r in archive["entries"]] == ["2026-12-23"]
    assert all(r["source"] == "recorded" and r["backfilled"] is False for r in archive["entries"])
    assert archive["signals"]["date"] == "2026-12-23"
    assert archive["signals"]["monthly_signal"]["S"] == 0.42
    assert archive["reserve"]["source"] == "frozen" and archive["reserve"]["count"] == 0
    assert set(archive["review"].keys()) == {"all", "1m", "3m", "1y", "1y_roll"}
    assert all(rv["source"] == "frozen" for rv in archive["review"].values())
    assert cloud_inputs.complete_archive(archive) is True

    summary = freezer.validate_archive(server, archive)
    assert summary["cutoff"] == "2027-01-03"
    assert summary["entry_count"] == 1
    assert all(sz <= 48 * 1024 for sz in summary["secret_b64_bytes"].values())

    # CLI dry-run exits 0 and writes nothing (including price/quantile caches); live write before cutoff exits 2.
    live.write(server.PRICE_CACHE_FILE, {"version": 1, "prices": {}})
    price_before = server.PRICE_CACHE_FILE.read_bytes()
    feed.now = pd.Timestamp("2026-12-26T21:10Z")
    assert freezer.main(["--dry-run"]) == 0
    assert not (directory / "gmas_v131_archive.json").exists()
    assert server.PRICE_CACHE_FILE.read_bytes() == price_before
    assert freezer.main([]) == 2
    assert not (directory / "gmas_v131_archive.json").exists()


def test_pre_cutover_rejects_non_recorded_invalid_dates_or_provisional_disk_file(env):
    feed, client, directory = env
    day1 = pd.Timestamp("2026-12-26T21:10Z")

    # Non-recorded sources (backfilled, reconstructed, derived, unknown) and invalid ISO dates must be rejected.
    for bad_payload in (
        {"version": 1, "entries": [{"date": "2026-12-23", "S": 0.42, "backfilled": True}]},
        {"version": 1, "entries": [{"date": "2026-12-23", "S": 0.42, "backfilled": False, "source": "reconstructed"}]},
        {"version": 1, "entries": [{"date": "2026-12-23", "S": 0.42, "backfilled": False, "source": "derived"}]},
        {"version": 1, "entries": [{"date": "2026-12-23", "S": 0.42, "backfilled": False, "source": "unknown"}]},
        {"version": 1, "entries": [{"date": "1999-99-99", "S": 0.42, "backfilled": False}]},
        {"version": 1, "entries": None},
        [],
    ):
        live.write(directory / "signal_history.json", bad_payload)
        with pytest.raises(ValueError, match="missing frozen archive"):
            cloud_inputs.encode(directory, now=day1.to_pydatetime())

    # pre_cutover_archive rejects malformed dates directly.
    assert not cloud_inputs.pre_cutover_archive({"provisional": True, "entries": [{"date": "not-a-date"}]})

    # complete_archive and provisional are mutually exclusive (cannot pass both).
    hybrid = {
        "provisional": True,
        "cutoff": "2027-01-03",
        "entries": [{"date": "2026-12-23", "S": 0.42, "source": "recorded", "backfilled": False}],
        "signals": {"date": "2026-12-23", "monthly_signal": {"S": 0.42}},
        "reserve": {"count": 0, "pct": 0},
        "review": {k: {"real_twr": 1.0} for k in ("all", "1m", "3m", "1y", "1y_roll")},
    }
    assert not cloud_inputs.complete_archive(hybrid)
    live.write(directory / "gmas_v131_archive.json", hybrid)
    with pytest.raises(ValueError, match="missing frozen archive"):
        cloud_inputs.encode(directory, now=day1.to_pydatetime())


def test_signals_ui_renders_projected_monitor_weights():
    src = (ROOT / "js" / "tabs" / "signals.js").read_text(encoding="utf-8")
    bundle = (ROOT / "js" / "main.js").read_text(encoding="utf-8")
    for text in (src, bundle):
        assert "监控候选（预计值）" in text
        assert "预计目标配置" in text
        assert "mw=gmTarget(s?.monitor)" in text
        assert "s.quality.as_of<cfg.v2_start_date" in text
