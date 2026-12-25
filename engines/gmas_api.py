"""Local Flask boundary. Inject clock and daily data at the app level in isolated tests."""
from datetime import date, datetime, timezone
from urllib.parse import urlsplit

from flask import request, jsonify

from .gmas_history import validate_target, DEFAULTS, ENGINE, FOMC, history, snapshot, associate
from .gmas_live import calendar, LOCK, NY, cuts, evaluate, fetch, fingerprint, read, write, yahoo
from .gmas_orders import Problem, amount, fresh_cash, plan, reference, require


def configure(path, raw, cfg, body, book, trades, funds, day):
    require(body.get('revision')==cfg['revision'],'revision_conflict',409)
    keys = {'v2_start_date','allow_fractional_shares','quantity_step','cash_source','linked_fund_ids'}
    require(set(body)<=keys|{'revision','reconciliation'})
    new = {**cfg,**{k:body[k] for k in keys if k in body}}
    date.fromisoformat(new['v2_start_date'])
    if new['v2_start_date']!=cfg['v2_start_date']:
        require(not raw.get('legacy') and not book['entries'] and
                not (path.parent/'gmas_v131_archive.json').exists(),'boundary_locked',409)
    require(type(new['allow_fractional_shares']) is bool and
            0<amount(new['quantity_step'])<=1 and
            (new['quantity_step']==1 or new['allow_fractional_shares']))
    require(new['cash_source'] in ('none','posted'))
    fresh_cash(funds,trades,new['linked_fund_ids'],day,{})
    new.pop('reconciliation',None)
    if 'reconciliation' in body:
        r = body['reconciliation']
        require(r['ledger_version']==fingerprint([trades,funds]),'ledger_conflict',409)
        require(type(r['pending']) is bool)
        new['reconciliation']=dict(day=day,available=amount(r['available']),
                                   pending=r['pending'],ledger_version=r['ledger_version'])
    new['revision']+=1
    raw.update(schema_version=2,gmas=new)
    write(path,raw)
    return dict(ok=True,revision=new['revision'],effective_at=day)


def dispatch(server, route, body):
    app = server.app
    now = app.config.get('GMAS_CLOCK',lambda:datetime.now(timezone.utc))()
    day = str(now.astimezone(NY).date())
    directory = server.DATA_DIR
    raw = read(server.MODEL_STATE_FILE,{})
    cfg = {**DEFAULTS,**raw.get('gmas',{})}
    book = history(directory)
    for entry in book["entries"]:
        validate_target(entry)
    if route=='settings':
        records=read(server.FUND_FILE,[])
        return dict(cfg,fund_refs=[reference(row) for row in records])
    if route=='signal-history':
        return dict(**book,engine_version=ENGINE)
    if route in ('settings/update','execution/update','rebalance','rebalance/preview'):
        trades,funds = server.get_trades(), server.get_fund_records()
        require(isinstance(trades,list) and isinstance(funds,list),'invalid_ledger',422)
        if route=='settings/update':
            return configure(server.MODEL_STATE_FILE,raw,cfg,body,book,trades,funds,day)
        if route=='execution/update':
            return associate(directory,book,body,trades,funds,cfg,day,now)
    provider = app.config.get('GMAS_PROVIDER',lambda *a:yahoo(server,*a))
    if route=='rebalance/preview':
        require(set(body)<={'new_cash','cash_source','quantity_step','linked_fund_ids'})
    if route=='market/refresh':
        require(body.get('scope','all') in ('all','daily'))
    cache = fetch(directory,provider,now,route in ('market/refresh','month-end/confirm'))
    cut,live,end = cuts(now)
    market = evaluate(directory,cache,cut,live)
    if route=='market/refresh':
        return dict(ok=True,quality=market['quality'])
    readonly = app.config.get("GMAS_READ_ONLY")
    issue = None if readonly else snapshot(directory,cache,now,cfg,book,app.config.get('GMAS_FOMC',FOMC),
                     body if route=='month-end/confirm' else None)
    snap = book['entries'][-1] if book['entries'] else None
    if route=='month-end/confirm':
        return dict(ok=True,confirmed=snap)
    due = snap and snap.get('deferred_to',snap['execution_date'])
    closed = bool(due and now>=calendar().session_close(due))
    if route=='signals':
        return dict(**market,confirmed=snap,issue=issue,
                    review_required=bool(closed and snap['execution_status'] not in
                                         ('completed','skipped')))
    preview = route=='rebalance/preview'
    used={}
    for item in book['entries']:
        for event in item.get('events',[]):
            refs=event['trade_refs']
            require(all(i<len(trades) for i in refs) and
                    event['evidence']==fingerprint([trades[i] for i in refs]),'execution_conflict',409)
            for key,value in event.get('used',{}).items():
                used[key]=used.get(key,0)+value
    cfg['used']=used
    if not snap or issue or market['quality']['status'] not in (('ready','provisional') if preview else ('ready',)):
        if preview:
            raise Problem('market_unavailable',503)
        reason = issue or 'not_ready'
        if server.compute_pure_cash_position(trades, funds, as_of_date=day) < 0:
            reason = 'negative_balance'
        return dict(decision='blocked',reason=reason,execution_allowed=False,
                    sell_orders=[],buy_orders=[],threshold=.08)
    market['window_closed']=closed
    try:
        output = plan(snap,market,cfg,trades,funds,day,body,preview)
    except Problem as err:
        if preview or err.status!=422:
            raise
        return dict(decision='blocked',reason=err.code,execution_allowed=False,
                    sell_orders=[],buy_orders=[],threshold=.08,ledger_version=fingerprint([trades,funds]))
    if readonly:
        output.update(execution_allowed=False, sell_orders=[], buy_orders=[], decision='blocked')
    if output['execution_allowed']:
        linked = cfg['linked_fund_ids'] if cfg['cash_source']=='posted' else []
        unspent = [(k,fresh_cash(funds,trades,[k],day,used)) for k in linked]
        write(directory/'gmas_batch.json',dict(batch_id=output['batch_id'],count=len(trades),funds=unspent,
              generation=market['generation'],quote_time=output['quote_time'],
              snapshot_id=snap['snapshot_id'],revision=cfg['revision'],ledger_version=output['ledger_version'],
              execution_date=output['execution_date'],orders=output['sell_orders']+output['buy_orders']))
    return output


def register(server):
    app = server.app

    def handler(route):
        try:
            origin = request.headers.get('Origin')
            require(request.remote_addr in ('127.0.0.1','::1') and
                    request.host.split(':')[0] in ('localhost','127.0.0.1') and
                    (not origin or urlsplit(origin).netloc==request.host),'local_only',403)
            body = request.get_json(silent=True) if request.method=='POST' else {}
            require(isinstance(body,dict) and not request.args)
            with LOCK:
                return jsonify(dispatch(server,route,body))
        except Problem as err:
            code,status = err.code,err.status
        except (ValueError,KeyError,IndexError,TypeError,OverflowError,AttributeError):
            code,status='invalid_input',400
        except Exception:
            code,status='unavailable',503
        return jsonify(ok=False,error_code=code,message=code,retryable=status==503),status

    for route in ('settings','signals','signal-history','rebalance','settings/update',
                  'rebalance/preview','execution/update','market/refresh','month-end/confirm'):
        app.add_url_rule('/api/gmas/'+route,'gmas_'+route,handler,defaults={'route':route},
                         methods=['POST' if '/' in route else 'GET'])
