"""One current record per month. Historical revisions never replace execution evidence."""
import pandas as pd

from .gmas_engine import signal
from .gmas_live import calendar, cuts, evaluate, fingerprint, read, write
from .gmas_orders import require

# https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm
FOMC = frozenset(('2026-01-28 2026-03-18 2026-04-29 2026-06-17 2026-07-29 '
                  '2026-09-16 2026-10-28 2026-12-09 2027-01-27 2027-03-17 '
                  '2027-04-28 2027-06-09 2027-07-28 2027-09-15 2027-10-27 '
                  '2027-11-17 2028-01-26').split())
ENGINE = 'GMAS-family-V1.4'
DEFAULTS = dict(v2_start_date='2027-01-04', deadband=.08, quantity_step=1,
                allow_fractional_shares=False, revision=0, cash_source='none',
                linked_fund_ids=[], engine_version=ENGINE)


def history(directory):
    obj = read(directory/'gmas_signal_history.json',dict(version=1,entries=[],revisions=[]))
    require(obj['version']==1 and isinstance(obj['entries'],list),'history_invalid',409)
    months = [r['signal_month'] for r in obj['entries']]
    require(sorted(set(months))==months,'history_conflict',409)
    return obj


def validate_target(row):
    # Gears have dynamic weights. Reuse the frozen indicators, never today's monitor.
    # A confirmed close requires every instrument. compute.seed_history restores
    # past public months without prices or execution rights.
    projected = (row.get('execution_status') == 'unknown' and 'snapshot_id' not in row
                 and 'prices' not in row and not row.get('events'))
    require(projected or 'QLD' in row.get('prices', {}), 'history_invalid', 409)
    expected = signal(pd.Series(row['indicators'], dtype=float), closed=True, current=True,
                      tradable=True)
    require(expected.get('gear') and all(row.get(k)==expected[k] for k in
            ('gear','scenario','weights')), 'history_invalid', 409)


def snapshot(directory, cache, now, cfg, book, fomc, confirm=None):
    _,_,end = cuts(now)
    cal = calendar()
    execution = str(cal.next_session(end).date())
    entries = book['entries']
    current = entries[-1] if entries else None
    month = str(end.date())[:7]
    require(not current or current['signal_month']<=month,'history_conflict',409)
    old = current if current and current['signal_month']==month else None
    if confirm is not None:
        require(confirm.get('signal_month')==month and
                confirm.get('snapshot_id')==(old or {}).get('snapshot_id') and
                confirm.get('revision')==(old or {}).get('revision',0),'snapshot_conflict',409)
    if execution<cfg['v2_start_date']:
        require(confirm is None,'before_start',422)
        return None
    result = evaluate(directory,cache,end)
    if result['quality']['status']!='ready' or cache['errors']:
        require(confirm is None,'market_unavailable',503)
        return 'unavailable'
    candidate = result['monitor']
    identity = fingerprint([ENGINE,month,result['fingerprint'],cfg['v2_start_date']])
    if old:
        if old['snapshot_id']==identity:
            return None
        if confirm is None:
            return 'revision_required'
        require(confirm.get('revise') is True and not old.get('events'),'revision_conflict',409)
        book['revisions'].append(entries.pop())
    previous = entries[-1] if entries else None
    indicators = result['indicators']
    row = dict(**candidate,as_of=str(end.date()),signal_month=month,execution_date=execution,
               previous_gear=previous['gear'] if previous else None,
               snapshot_id=identity,revision=(old or {}).get('revision',0)+1,
               status='confirmed',engine_version=ENGINE,config_revision=cfg['revision'],
               quality={k:v for k,v in result['quality'].items() if k!='fetched_at'},
               reason_codes=[candidate['scenario'],'market_revision' if old else 'month_end'],
               execution_status='pending',events=[],prices=result['prices'],indicators=indicators,
               defer_suggested=execution in fomc and (indicators['vxn']>23 or indicators['move']>110))
    validate_target(row)
    entries.append(row)
    write(directory/'gmas_signal_history.json',book)
    return None


def associate(directory, book, body, trades, funds, cfg, day, now):
    batch = read(directory/'gmas_batch.json',{})
    require(batch and batch['batch_id']==body.get('batch_id'),'batch_conflict',409)
    snap = book['entries'][-1]
    require(batch['snapshot_id']==snap['snapshot_id'] and batch['revision']==cfg['revision'],
            'snapshot_conflict',409)
    status,refs = body['status'],body.get('trade_refs',[])
    require(status in ('partial','completed','skipped','exception','deferred'))
    require(isinstance(refs,list) and all(type(i) is int and 0<=i<len(trades) for i in refs))
    require(len(set(refs))==len(refs))
    event = dict(batch_id=batch['batch_id'],status=status,trade_refs=refs,
                 evidence=fingerprint([trades[i] for i in refs]),day=day)
    if any(all(previous.get(k)==v for k,v in event.items()) for previous in snap['events']):
        return dict(ok=True,status=status)
    require(snap['execution_status'] not in ('completed','skipped','exception'),'closed',409)
    latest = read(directory/'gmas_market_cache.json',{})
    require(latest.get('generation')==batch['generation'] and
            latest.get('fetched_at')==batch['quote_time'] and
            0<=now.timestamp()-latest['time']<600,'quote_conflict',409)
    same = [e for e in snap['events'] if e['batch_id']==batch['batch_id']]
    seen = {i for event in snap['events'] for i in event['trade_refs']}
    require(not seen.intersection(refs),'duplicate_trade',409)
    n = batch['count']
    require(fingerprint([trades[:n],funds])==batch['ledger_version'],'ledger_conflict',409)
    require(day==batch['execution_date'],'window_missed',409)
    if status in ('partial','completed'):
        prior = [i for e in same for i in e['trade_refs']]
        require(refs and sorted(prior+refs)==list(range(n,len(trades))),'invalid_refs',422)
        for e in same:
            require(e['evidence']==fingerprint([trades[i] for i in e['trade_refs']]),'ledger_conflict',409)
        remaining = {(r['symbol'],r['side']):r['quantity'] for r in batch['orders']}
        for i in prior+refs:
            t = trades[i]
            key = (t['symbol'].replace('BRK-B','BRK.B'),{'买入':'buy','卖出':'sell'}[t['action']])
            require(t['date']==day and key in remaining and 0<t['shares']<=remaining[key]
                    and t.get('type') not in ('分红','合股拆股'),'unmatched_trade',422)
            remaining[key]-=t['shares']
        if status=='completed':
            require(not any(remaining.values()) and all(k[1]=='buy' for k in remaining),
                    'unfinished',422)
    else:
        require(not refs and len(trades)==n)
        require(now<calendar().session_close(day),'window_missed',409)
    # Attribute only actual settled buys against the remaining linked amount.
    debit = sum(trades[i]['price']*trades[i]['shares']+trades[i].get('commission',0)
                for i in refs if trades[i]['action']=='买入' and not trades[i].get('fund_id'))
    event['used']={}
    for key,remaining_cash in batch.get('funds',[]):
        remaining_cash-=sum(e['used'].get(key,0) for e in same)
        spend=min(debit,max(0,remaining_cash))
        event['used'][key]=spend
        debit-=spend
    if status=='deferred':
        require(snap['defer_suggested'] and 'deferred_to' not in snap,'invalid_deferral',422)
        snap['deferred_to']=str(calendar().next_session(pd.Timestamp(day)).date())
        event['reason']='fomc'
    snap['execution_status']=status
    snap['events'].append(event)
    write(directory/'gmas_signal_history.json',book)
    return dict(ok=True,status=status)
