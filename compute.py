"""Publish one validated batch from an isolated temporary ledger copy."""
import json
import os
import re
import sys
import shutil
import time
from engines.cloud_inputs import FILES, restore, digest
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from contextlib import contextmanager

import server
from engines.gmas_live import NY, read, write, LOCK, calendar, cuts
from engines.gmas_public import sanitize, project, TRADE
from engines.gmas_routes import routes
from engines.public_gate import asset_symbols as _asset_analysis_symbols, check_bytes, verify

app = server.app
OUTPUT_DIR = Path(__file__).resolve().parent/'data'/'computed'


def _sanitize_trades(data):
    return project(data,[TRADE])


@contextmanager
def isolated(directory, secrets=None):
    names = ('TRADES_FILE','FUND_FILE','MODEL_STATE_FILE','SIGNAL_HISTORY_FILE',
             'PRICE_CACHE_FILE','QUANTILE_CACHE_FILE')
    original = {k:getattr(server,k) for k in (*names,'DATA_DIR')}
    try:
        if secrets is not None:
            restore(secrets, directory)
        for name in names:
            src = original[name]
            dst = directory/src.name
            if secrets is not None:
                setattr(server,name,dst)
                continue
            if src.exists():
                shutil.copyfile(src,dst)
            elif name in names[:3]:
                raise ValueError('missing input')
            setattr(server,name,dst)
        for filename in () if secrets is not None else ('gmas_signal_history.json', 'gmas_v131_archive.json'):
            src = server.DATA_DIR/filename
            if src.exists():
                shutil.copyfile(src,directory/src.name)
        server.DATA_DIR = directory
        yield
    finally:
        for name,value in original.items():
            setattr(server,name,value)


def merge_history(previous, current):
    rows = {}
    for row in previous['entries']+current['entries']:
        month = row['signal_month']
        if month in rows and rows[month]!=row:
            raise ValueError('conflicting public month')
        rows[month]=row
    current['entries']=[rows[k] for k in sorted(rows)]


def check_months(entries, start):
    """Require each eligible exchange month end, including the initial transition."""
    cal = calendar()
    now = app.config.get('GMAS_CLOCK',lambda:datetime.now(timezone.utc))()
    end = cuts(now)[2]
    for row in reversed(entries):
        execution = str(cal.next_session(end).date())
        if (execution < start or row['as_of'] != str(end.date()) or
                row['execution_date'] != execution):
            raise ValueError('history date conflict')
        end = cal.previous_session(cal.date_to_session(end.replace(day=1),direction='next'))
    if str(cal.next_session(end).date()) >= start:
        raise ValueError('missing prior month')


def prior_history(previous, history):
    prior=read(previous/'version.json',{})
    if prior.get('batch'):
        last={p.name:read(p,None) for p in previous.glob('*.json') if p.name!='version.json'}
        if digest(last)!=prior['batch']:
            raise ValueError('damaged prior batch')
    if (previous/history).exists():
        old=sanitize(history,read(previous/history,None))
        return old
    elif prior.get('gmas') or any(previous.glob('gmas-*.json')):
        raise ValueError('missing prior history')


def seed_history(old):
    """Restore previous months before deriving drift, theory and review.
    Only the latest month is reconstructed from fresh market data.
    """
    path=server.DATA_DIR/'gmas_signal_history.json'
    if path.exists():
        return
    now=app.config.get('GMAS_CLOCK',lambda:datetime.now(timezone.utc))()
    month=str(cuts(now)[2].date())[:7]
    entries=[]
    for row in (old or {}).get('entries',[]):
        if row['signal_month']<month:
            entries.append(dict(row,previous_gear=entries[-1]['gear'] if entries else None,
                                events=[],execution_status='unknown'))
    write(path,dict(version=1,entries=entries,revisions=[]))


def bind_confirmation():
    state=read(server.MODEL_STATE_FILE,{})
    local=state.get('_cloud_confirmation')
    if not local:
        return
    path=server.DATA_DIR/'gmas_signal_history.json'
    book=read(path,None)
    rows=book['entries']
    month=local['signal_month']
    if not rows or month>rows[-1]['signal_month']:
        raise ValueError('future local confirmation')
    if month==rows[-1]['signal_month']:
        if local['config_revision']>state.get('gmas',{}).get('revision',0):
            raise ValueError('stale settings')
        rows[-1]['config_revision']=local['config_revision']
        write(path,book)
    projected=sanitize('gmas-signal-history.json',dict(entries=rows,engine_version='GMAS-family-V1.4'))
    if local not in projected['entries']:
        raise ValueError('local confirmation conflict')


def generate(client, previous, cloud=False):
    docs = {}
    sync = client.post('/api/corp-actions/sync',json={})
    if (sync.status_code!=200 or not sync.json.get('ok') or
            any(x.get('reason','').startswith('yfinance:') for x in sync.json.get('skipped',[]))):
        raise ValueError('corporate action sync failed')

    raw_missing = []

    def collect(url,name):
        response = client.get(url)
        if response.status_code!=200:
            raise ValueError('endpoint failed: '+name)
        data=response.get_json()
        if isinstance(data,dict) and (data.get('status')=='invalid' or
                data.get('issue') or data.get('reason')=='missing_quote'):
            raise ValueError('invalid snapshot: '+name)
        if name=='gmas-signals.json' and isinstance(data,dict):
            raw_missing[:]=((data.get('quality') or {}).get('missing_symbols') or [])
        docs[name]=sanitize(name,data)

    history='gmas-signal-history.json'
    old=prior_history(previous,history)
    if cloud:
        seed_history(old)
        collect('/api/gmas/signals','gmas-signals.json')
        bind_confirmation()
    for url,name in routes():
        if name=='version.json':
            continue
        collect(url,name)
        if name=='allocation.json':
            for sym in _asset_analysis_symbols(docs[name]):
                collect('/api/asset-analysis/'+sym,'asset-analysis-'+sym+'.json')
    signals=docs['gmas-signals.json']
    if signals['quality']['status'] not in ('ready','provisional'):
        q=signals['quality']
        missing=','.join(s for s in raw_missing if isinstance(s,str) and re.fullmatch(r'[A-Z0-9.^-]{1,16}',s))
        detail=q['status']+(':'+missing if missing else '')
        raise ValueError('incomplete market: '+detail)
    if old:
        merge_history(old,docs[history])
    entries=docs[history]['entries']
    check_months(entries,docs['gmas-settings.json']['v2_start_date'])
    if (entries[-1] if entries else None)!=signals['confirmed']:
        raise ValueError('inconsistent latest signal')
    prev_meta = read(previous/'archive-v131-meta.json',{})
    prev_derived = prev_meta.get('source')=='derived' and not prev_meta.get('complete')
    for name,value in docs.items():
        if not prev_derived and name.startswith('archive-v131-') and (previous/name).exists() and read(previous/name,None)!=value:
            raise ValueError('frozen archive conflict')
    batch=digest(docs)
    collect('/api/version','version.json')
    docs['version.json']['batch']=batch
    docs['version.json']['updated_at']=datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.%fZ')
    return docs


def publish(docs, destination, work):
    verify(docs)
    stage=work/'public'
    stage.mkdir()
    for name,value in docs.items():
        write(stage/name,value)
    if any(p.is_symlink() or not p.is_file() for p in stage.iterdir()):
        raise ValueError('unexpected staged entry')
    check_bytes({p.name:p.read_bytes() for p in stage.iterdir()})
    old=work/'previous'
    if destination.exists():
        destination.rename(old)
    try:
        stage.rename(destination)
    except Exception:
        if old.exists():
            old.rename(destination)
        raise


def main(secrets=None):
    with LOCK, tempfile.TemporaryDirectory(dir=OUTPUT_DIR.parent,prefix='.gmas-') as tmp:
        work=Path(tmp)
        with isolated(work,secrets):
            docs=generate(app.test_client(),OUTPUT_DIR,secrets is not None)
        now = app.config.get('GMAS_CLOCK',lambda:datetime.now(timezone.utc))()
        today = str(now.astimezone(NY).date())
        boundary = docs['gmas-settings.json']['v2_start_date']
        if secrets is not None and today >= boundary and not docs['archive-v131-meta.json'].get('complete'):
            raise ValueError('incomplete archive')
        publish(docs,OUTPUT_DIR,work)


_SAFE_ERROR_CODES = {
    'inconsistent input generation': 'inconsistent_digest',
    'invalid private input': 'invalid_private_input',
    'missing frozen archive': 'missing_frozen_archive',
    'secret size limit': 'secret_size_limit',
    'invalid codec': 'invalid_codec',
    'corporate action sync failed': 'corp_actions_sync_failed',
    'incomplete market': 'market_incomplete',
    'conflicting public month': 'conflicting_public_month',
    'history date conflict': 'history_date_conflict',
    'missing prior month': 'missing_prior_month',
    'damaged prior batch': 'damaged_prior_batch',
    'missing prior history': 'missing_prior_history',
    'future local confirmation': 'future_local_confirmation',
    'stale settings': 'stale_settings',
    'local confirmation conflict': 'local_confirmation_conflict',
    'inconsistent latest signal': 'inconsistent_latest_signal',
    'frozen archive conflict': 'frozen_archive_conflict',
    'incomplete archive': 'incomplete_archive',
    'missing input': 'missing_input',
    'unexpected staged entry': 'unexpected_staged_entry',
    'incomplete batch': 'incomplete_batch',
    'batch mismatch': 'batch_mismatch',
    'invalid version': 'invalid_version',
    'unexpected public field': 'unexpected_public_field',
    'noncanonical file': 'noncanonical_file',
}
_SAFE_CODE_RE = re.compile(r'^[A-Za-z0-9_.:,^=-]{1,120}$')
_TRANSIENT_PREFIXES = (
    'corp_actions_sync_failed',
    'market_incomplete',
    'invalid_snapshot:',
    'endpoint_failed:',
    'unexpected:ConnectionError',
    'unexpected:TimeoutError',
    'unexpected:HTTPError',
    'unexpected:OSError',
    'unexpected:URLError',
)
_ALLOWED_SECRET_KEYS = frozenset((*FILES, 'GMAS_INPUT_DIGEST'))


def classify_error(exc):
    """Map an exception to a closed, leak-free reason code for CI logs."""
    msg = str(exc) if isinstance(exc, ValueError) else ''
    if msg in _SAFE_ERROR_CODES:
        code = _SAFE_ERROR_CODES[msg]
    elif msg.startswith('missing secret: '):
        key = msg[len('missing secret: '):]
        code = 'missing_secret:' + (key if key in _ALLOWED_SECRET_KEYS else 'unknown')
    elif msg.startswith('endpoint failed: '):
        name = msg[len('endpoint failed: '):]
        code = 'endpoint_failed:' + (name if re.fullmatch(r'[A-Za-z0-9_.-]{1,64}', name) else 'unknown')
    elif msg.startswith('invalid snapshot: '):
        name = msg[len('invalid snapshot: '):]
        code = 'invalid_snapshot:' + (name if re.fullmatch(r'[A-Za-z0-9_.-]{1,64}', name) else 'unknown')
    elif msg.startswith('incomplete market: '):
        detail = msg[len('incomplete market: '):]
        status, _, syms = detail.partition(':')
        status = status if status in ('partial', 'stale', 'invalid', 'unavailable') else 'unknown'
        safe_syms = [s for s in syms.split(',') if re.fullmatch(r'[A-Z0-9.^-]{1,16}', s)][:8]
        code = 'market_incomplete:' + status + (':' + ','.join(safe_syms) if safe_syms else '')
    elif isinstance(exc, KeyError) and exc.args and exc.args[0] in _ALLOWED_SECRET_KEYS:
        code = 'missing_secret:' + str(exc.args[0])
    else:
        cls_name = type(exc).__name__
        if not re.fullmatch(r'[A-Za-z_][A-Za-z0-9_]{0,40}', cls_name):
            cls_name = 'error'
        code = 'unexpected:' + cls_name
    return code if _SAFE_CODE_RE.fullmatch(code) else 'unexpected:error'


def run_cloud_cli(env, attempts=2, retry_delay=15, sleep_fn=time.sleep):
    """Run cloud batch generation with one transient retry and sanitized failure output."""
    for attempt in range(1, max(1, attempts) + 1):
        try:
            main(dict(env))
            return 0
        except Exception as exc:
            code = classify_error(exc)
            if attempt < attempts and code.startswith(_TRANSIENT_PREFIXES):
                sleep_fn(retry_delay)
                continue
            print('BATCH_REJECTED:' + code, file=sys.stderr)
            return 1
    return 1


if __name__=='__main__':
    if sys.argv[1:]==['--cloud']:
        raise SystemExit(run_cloud_cli(os.environ))
    main(None)
