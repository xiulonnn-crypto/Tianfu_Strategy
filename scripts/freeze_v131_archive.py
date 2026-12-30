# -*- coding: utf-8 -*-
"""Build and validate the official Option 1A frozen v1.3.1 archive.

Option 1A policy:
- Include ONLY authentic recorded entries from data/signal_history.json
  (backfilled=False, date <= cutoff). Never mix reconstructed/backfilled rows.
- Compute 5-period account_nav reviews, reserve pool summary, and latest signals
  as of cutoff (default: v2_start_date - 1 day = 2027-01-03).
- Verify complete_archive(), public projection sanitization, and 48 KiB Secret cap
  in an isolated temporary directory before writing any file.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from engines import cloud_inputs, gmas_public, gmas_routes, m4_review  # noqa: E402
from engines.gmas_history import DEFAULTS  # noqa: E402
from engines.gmas_live import NY, read  # noqa: E402

_QE_PUBLIC_FIELDS = (
    "vix_3y_pctile",
    "qqqm_change_pct",
    "qqqm_above_ema200",
    "pe_10y_pctile",
    "pe_3y_pctile",
    "ema200_deviation_3y_pctile",
    "ema20_deviation_3y_pctile",
    "qqqm_drop_3y_pctile",
)


def _iso_date(value) -> bool:
    if not isinstance(value, str) or len(value) != 10:
        return False
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def _recorded_entries(raw_history: dict, cutoff: str) -> list[dict]:
    """Keep unique recorded (non-backfilled) entries on or before cutoff."""
    if not isinstance(raw_history, dict) or not isinstance(raw_history.get("entries"), list):
        return []
    by_day = {}
    for row in raw_history["entries"]:
        if not isinstance(row, dict):
            continue
        day = row.get("date")
        if not _iso_date(day) or day > cutoff:
            continue
        if row.get("backfilled") or row.get("source", "recorded") != "recorded":
            continue
        by_day[day] = dict(row, backfilled=False, source="recorded")
    return [by_day[d] for d in sorted(by_day)]


def build_archive(server_mod, cutoff: str | None = None) -> dict:
    """Build a complete Option 1A v1.3.1 frozen archive dict without mutating disk."""
    state = read(server_mod.MODEL_STATE_FILE, {})
    boundary = (state.get("gmas") or {}).get("v2_start_date") or DEFAULTS["v2_start_date"]
    expected_cutoff = (date.fromisoformat(boundary) - timedelta(days=1)).isoformat()
    if cutoff is not None and cutoff != expected_cutoff:
        raise ValueError("cutoff must equal v2_start_date - 1 day (" + expected_cutoff + ")")
    target_cutoff = expected_cutoff

    raw_history = read(server_mod.SIGNAL_HISTORY_FILE, {})
    recorded = _recorded_entries(raw_history, target_cutoff)
    if not recorded:
        raise ValueError("no recorded signal_history entries found on or before " + target_cutoff)

    orig_clock = server_mod.app.config.get("GMAS_CLOCK")
    orig_loader = server_mod.load_signal_history
    orig_trades = server_mod.get_trades
    orig_funds = server_mod.get_fund_records
    orig_data_dir = server_mod.DATA_DIR
    orig_sh_file = server_mod.SIGNAL_HISTORY_FILE
    orig_price_cache = server_mod.PRICE_CACHE_FILE
    orig_quantile_cache = server_mod.QUANTILE_CACHE_FILE
    frozen_dt = datetime.fromisoformat(boundary + "T21:00:00+00:00")
    try:
        server_mod.app.config["GMAS_CLOCK"] = lambda: frozen_dt
        server_mod.load_signal_history = lambda: {"version": 1, "entries": [dict(r) for r in recorded]}
        server_mod.get_trades = lambda: [
            t for t in orig_trades() if isinstance(t, dict) and str(t.get("date", ""))[:10] <= target_cutoff
        ]
        server_mod.get_fund_records = lambda: [
            f for f in orig_funds() if isinstance(f, dict) and str(f.get("date", ""))[:10] <= target_cutoff
        ]
        # Build derived history, signals, reserve and 5-period reviews inside isolated caches
        # so neither --dry-run nor live freeze mutates live data/ caches.
        with tempfile.TemporaryDirectory(prefix="gmas-freeze-calc-") as tmp_dir:
            tmp = Path(tmp_dir)
            try:
                for attr, fname in (
                    ("PRICE_CACHE_FILE", "price_cache.json"),
                    ("QUANTILE_CACHE_FILE", "quantile_cache.json"),
                ):
                    src = getattr(server_mod, attr)
                    dst = tmp / fname
                    if src.exists():
                        shutil.copyfile(src, dst)
                    setattr(server_mod, attr, dst)
                for fname in ("gmas_market_cache.json", "gmas_indicator_cache.json"):
                    src = orig_data_dir / fname
                    if src.exists():
                        shutil.copyfile(src, tmp / fname)
                filtered_sh = tmp / "signal_history.json"
                filtered_sh.write_text(
                    json.dumps({"version": 1, "entries": recorded}, ensure_ascii=False),
                    encoding="utf-8",
                )
                server_mod.DATA_DIR = tmp
                server_mod.SIGNAL_HISTORY_FILE = filtered_sh
                with server_mod.app.test_request_context():
                    enriched = server_mod.api_signal_history().get_json()
                entries = [
                    dict(row, backfilled=False, source="recorded")
                    for row in enriched.get("entries", [])
                    if isinstance(row, dict) and _iso_date(row.get("date")) and row["date"] <= target_cutoff
                ]
                if not entries:
                    entries = recorded
                filtered_sh.write_text(
                    json.dumps({"version": 1, "entries": entries}, ensure_ascii=False),
                    encoding="utf-8",
                )
                signals_obj = m4_review.report(server_mod, "archive/v131/signals")
                signals_obj.pop("m4", None)
                last = entries[-1]
                qe = {}
                if last.get("vix") is not None:
                    qe["vix_price"] = last["vix"]
                for key in _QE_PUBLIC_FIELDS:
                    if last.get(key) is not None:
                        qe[key] = last[key]
                if qe:
                    signals_obj["quantile_engine"] = qe

                reserve_obj = m4_review.report(server_mod, "archive/v131/reserve")
                reserve_obj.pop("m4", None)
                reserve_obj["status"] = "ready"
                reserve_obj["source"] = "frozen"

                review_map = {}
                for period in gmas_routes.PERIODS:
                    rv = m4_review.report(server_mod, "archive/v131/review", period)
                    rv.pop("m4", None)
                    twr = rv.get("real_twr")
                    if type(twr) not in (int, float) or not math.isfinite(twr):
                        raise ValueError("incomplete review period: " + period)
                    rv["status"] = "ready"
                    rv["source"] = "frozen"
                    review_map[period] = rv
            finally:
                server_mod.DATA_DIR = orig_data_dir
                server_mod.SIGNAL_HISTORY_FILE = orig_sh_file
                server_mod.PRICE_CACHE_FILE = orig_price_cache
                server_mod.QUANTILE_CACHE_FILE = orig_quantile_cache
    finally:
        server_mod.load_signal_history = orig_loader
        server_mod.get_trades = orig_trades
        server_mod.get_fund_records = orig_funds
        if orig_clock is None:
            server_mod.app.config.pop("GMAS_CLOCK", None)
        else:
            server_mod.app.config["GMAS_CLOCK"] = orig_clock

    archive = {
        "version": 1,
        "cutoff": target_cutoff,
        "entries": entries,
        "signals": signals_obj,
        "reserve": reserve_obj,
        "review": review_map,
    }
    if not cloud_inputs.complete_archive(archive):
        raise ValueError("generated archive failed complete_archive check")
    return archive


def validate_archive(server_mod, archive: dict) -> dict:
    """Validate frozen archive against cloud_inputs.encode (48 KiB cap) and post-cutover readback."""
    state = read(server_mod.MODEL_STATE_FILE, {})
    boundary = (state.get("gmas") or {}).get("v2_start_date") or DEFAULTS["v2_start_date"]
    raw_bytes = json.dumps(archive, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    with tempfile.TemporaryDirectory(prefix="gmas-freeze-val-") as tmp_dir:
        d = Path(tmp_dir)
        for src_attr, name in (
            ("TRADES_FILE", "trades.json"),
            ("FUND_FILE", "fund_records.json"),
            ("MODEL_STATE_FILE", "model_state.json"),
            ("SIGNAL_HISTORY_FILE", "signal_history.json"),
        ):
            src = getattr(server_mod, src_attr)
            if src.exists():
                shutil.copyfile(src, d / name)
        gmas_hist = server_mod.DATA_DIR / "gmas_signal_history.json"
        if gmas_hist.exists():
            shutil.copyfile(gmas_hist, d / "gmas_signal_history.json")
        (d / "gmas_v131_archive.json").write_bytes(raw_bytes)
        post_dt = datetime.fromisoformat(boundary + "T21:00:00+00:00")
        encoded = cloud_inputs.encode(d, now=post_dt)

        orig_data_dir = server_mod.DATA_DIR
        orig_clock = server_mod.app.config.get("GMAS_CLOCK")
        orig_price_cache = server_mod.PRICE_CACHE_FILE
        orig_quantile_cache = server_mod.QUANTILE_CACHE_FILE
        try:
            for attr, name in (
                ("PRICE_CACHE_FILE", "price_cache.json"),
                ("QUANTILE_CACHE_FILE", "quantile_cache.json"),
            ):
                src = getattr(server_mod, attr)
                if src.exists():
                    shutil.copyfile(src, d / name)
                setattr(server_mod, attr, d / name)
            server_mod.DATA_DIR = d
            server_mod.app.config["GMAS_CLOCK"] = lambda: post_dt
            for route in (
                "archive/v131/meta",
                "archive/v131/signals",
                "archive/v131/signal-history",
                "archive/v131/reserve",
            ):
                out = m4_review.report(server_mod, route)
                if out.get("status") == "invalid":
                    raise ValueError("invalid readback for " + route)
                gmas_public.sanitize(route.replace("/", "-") + ".json", out)
            meta = m4_review.report(server_mod, "archive/v131/meta")
            if not meta.get("complete") or meta.get("source") != "frozen":
                raise ValueError("archive meta not frozen/complete")
            res_out = m4_review.report(server_mod, "archive/v131/reserve")
            if res_out.get("source") != "frozen" or res_out.get("status") != "ready":
                raise ValueError("archive reserve not frozen/ready")
            for period in gmas_routes.PERIODS:
                out = m4_review.report(server_mod, "archive/v131/review", period)
                if out.get("status") != "ready" or out.get("source") != "frozen":
                    raise ValueError("invalid review readback for " + period)
                gmas_public.sanitize("archive-v131-review-" + period + ".json", out)
        finally:
            server_mod.DATA_DIR = orig_data_dir
            server_mod.PRICE_CACHE_FILE = orig_price_cache
            server_mod.QUANTILE_CACHE_FILE = orig_quantile_cache
            if orig_clock is None:
                server_mod.app.config.pop("GMAS_CLOCK", None)
            else:
                server_mod.app.config["GMAS_CLOCK"] = orig_clock

    return {
        "cutoff": archive["cutoff"],
        "entry_count": len(archive["entries"]),
        "raw_bytes": len(raw_bytes),
        "secret_b64_bytes": {k: len(v) for k, v in encoded.items() if k.endswith("_B64")},
        "digest": encoded["GMAS_INPUT_DIGEST"],
    }


def _atomic_write(path: Path, raw_bytes: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_name = None
    try:
        with tempfile.NamedTemporaryFile("wb", dir=path.parent, prefix=".gmas-archive-", delete=False) as tmp:
            tmp_name = tmp.name
            tmp.write(raw_bytes)
        os.chmod(tmp_name, 0o600)
        os.replace(tmp_name, path)
    except Exception:
        if tmp_name and os.path.exists(tmp_name):
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
        raise


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build & verify Option 1A frozen v1.3.1 archive.")
    parser.add_argument("--cutoff", help="Cutoff date YYYY-MM-DD (default: v2_start_date - 1 day)")
    parser.add_argument("--output", help="Output path (default: data/gmas_v131_archive.json)")
    parser.add_argument("--dry-run", action="store_true", help="Validate only; do not write output")
    parser.add_argument("--force", action="store_true", help="Overwrite existing archive file")
    parser.add_argument("--allow-early", action="store_true", help="Allow writing before cutoff date")
    args = parser.parse_args(argv)

    import server

    archive = build_archive(server, cutoff=args.cutoff)
    summary = validate_archive(server, archive)
    raw_bytes = json.dumps(archive, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

    print(
        "Validated Option 1A archive: cutoff=%s entries=%d raw=%d B digest=%s"
        % (summary["cutoff"], summary["entry_count"], summary["raw_bytes"], summary["digest"][:16])
    )
    for key, size in summary["secret_b64_bytes"].items():
        print("  %s: %d B / 49152 B (%.1f%%)" % (key, size, size / 49152 * 100))

    if args.dry_run:
        print("Dry-run complete (no file written).")
        return 0

    target = Path(args.output) if args.output else (server.DATA_DIR / "gmas_v131_archive.json")
    clock = server.app.config.get("GMAS_CLOCK", lambda: datetime.now(timezone.utc))
    today_ny = str(clock().astimezone(NY).date())
    live_default = target.resolve() == (server.DATA_DIR / "gmas_v131_archive.json").resolve()
    if live_default and today_ny < archive["cutoff"] and not args.allow_early:
        print(
            "Refusing to activate live %s before cutoff %s (today NY=%s). "
            "Use --dry-run, --output <staging>, or wait until %s 00:00 America/New_York."
            % (target, archive["cutoff"], today_ny, archive["cutoff"]),
            file=sys.stderr,
        )
        return 2
    if target.exists() and not args.force:
        print("Refusing to overwrite existing %s without --force." % target, file=sys.stderr)
        return 2

    _atomic_write(target, raw_bytes)
    print("Wrote frozen archive to %s (%d B)." % (target, len(raw_bytes)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
