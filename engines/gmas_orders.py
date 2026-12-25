"""Private ledger to advisory legs. No broker access and no ledger writes."""
import math
from datetime import date

import numpy as np

from .gmas_engine import ASSETS
from .gmas_live import fingerprint
from .gmas_rebalance import decide


class Problem(Exception):
    def __init__(self, code, status=422):
        self.code, self.status = code, status


def require(ok, code='invalid_input', status=400):
    if not ok:
        raise Problem(code,status)


def amount(value):
    require(type(value) in (float,int) and math.isfinite(value) and value>=0)
    return float(value)


def ledger(trades, funds, day):
    balances = {}
    cash = 0.
    for row in funds:
        if date.fromisoformat(row['date']).isoformat()>day:
            continue
        v = row['amount']
        require(type(v) in (int,float) and math.isfinite(v))
        cash += -abs(v) if '出金' in row.get('note','') else v
    # Stable sorting preserves the order of same-day split pairs and fills.
    for row in sorted(trades, key=lambda r: r['date']):
        if date.fromisoformat(row['date']).isoformat()>day:
            continue
        sym = row['symbol'].upper().replace('BRK-B','BRK.B')
        require(row['action'] in ('买入','卖出'))
        delta = amount(row['shares'])*(1 if row['action']=='买入' else -1)
        balances[sym]=balances.get(sym,0)+delta
        require(balances[sym]>=-1e-9, 'negative_balance', 422)
        if row.get('type') not in ('分红','合股拆股'):
            price = amount(row['price'])
            require(price>0)
            cash -= delta*price+amount(row.get('commission',0))
    require(not any(abs(v)>1e-9 and k not in ASSETS for k,v in balances.items()),
            'unresolved_assets',422)
    require(cash>=-1e-8 and min(balances.values(),default=0)>=-1e-9,'negative_balance',422)
    return np.array([max(0.,balances.get(k,0)) for k in ASSETS]),max(0.,cash)


def reference(row):
    return row.get('id') or fingerprint(row)


def fresh_cash(funds, trades, refs, day, used):
    require(isinstance(refs,list) and all(isinstance(i,str) for i in refs))
    require(len(refs)==len(set(refs)),'duplicate_reference',422)
    total = 0.
    for key in refs:
        hits = [r for r in funds if reference(r)==key]
        require(len(hits)==1,'ambiguous_reference',422)
        row = hits[0]
        require(row['date']<=day and row['amount']>0 and '出金' not in row.get('note',''),
                'unavailable_funds',422)
        spent = amount(used.get(key,0))
        for t in trades:
            if t.get('fund_id')==key:
                spent += amount(t['shares'])*amount(t['price'])+amount(t.get('commission',0))
        require(spent<=row['amount'],'overspent_reference',422)
        total += row['amount']-spent
    return total


def legs(q, cash, prices, target, reason, fresh, available, step=1., fee=.0005, buffer=.002):
    require(0<step<=1 and 0<=available<=cash and 0<=fresh<=cash,'cash_limit',422)
    p = np.asarray(prices,float)
    w = np.asarray(target,float)
    require(np.isfinite(p).all() and min(p)>0,'invalid_quote',503)
    nav = q@p+cash
    gap = nav*w-q*p
    goal = np.floor(nav*w/p/step)*step
    fill = reason=='cash_fill'
    sells, buys, fragments = [], [], []
    held = q.copy()
    budget = min(fresh,available) if fill else available
    def add(rows,i,n,side):
        rows.append(dict(sequence=len(sells)+len(buys)+1,symbol=ASSETS[i],side=side,
                         current=float(q[i]),target=float(goal[i]),quantity=float(n),
                         price=float(p[i]),amount=float(n*p[i]),fee=float(n*p[i]*fee),reason=reason))
    if not fill and reason!='hold':
        for i in sorted(range(5),key=lambda j:(w[j]!=0,gap[j])):
            n = math.floor(max(0,q[i]-goal[i])/step)*step
            if n>0:
                add(sells,i,n,'sell')
            if not w[i] and q[i]-n>1e-9:
                fragments.append(ASSETS[i])
    # Release buy suggestions only after all sales are reconciled in the ledger.
    if not sells and not fragments and reason!='hold':
        for i in np.argsort(-gap,kind='stable'):
            unit = p[i]*(1+buffer)*(1+fee)
            n = math.floor(max(0,min(goal[i]-q[i],budget/unit))/step)*step
            if i==0:
                # Bound QLD even if all remaining confirmed cash is spent at the buffer.
                cap = .4*(nav-available*(fee+buffer))/(p[i]*(1+buffer))
                n = min(n,math.floor(max(0,cap-q[i])/step)*step)
            if n>0:
                budget -= n*unit
                held[i]+=n
                add(buys,i,n,'buy')
    spent = sum(r['amount']*(1+buffer)*(1+fee) for r in buys)
    require(spent<=available+1e-8,'cash_limit',422)
    after = cash-spent
    return dict(sell_orders=sells,buy_orders=buys,fragments=fragments,
                fees=sum(r['fee'] for r in sells+buys),budget=available,cash_after=after,
                residual_drift=float(abs(w-held*p/(held@p+after)).sum()),
                residual_basis='confirmed_cash_and_proposed_buys',buffer=buffer)


def plan(snap, market, cfg, trades, funds, day, body, simulation):
    version = fingerprint([trades,funds])
    q,cash = ledger(trades,funds,day)
    old,old_cash = ledger(trades,funds,snap['as_of'])
    target = snap['weights']
    close = np.array([snap['prices'][s] for s in ASSETS])
    prices = np.array([market['prices'][s] for s in ASSETS])
    source = body.get('cash_source',cfg['cash_source'])
    require(source in ('none','posted','simulated'))
    refs = body.get('linked_fund_ids',cfg.get('linked_fund_ids',[]))
    new = amount(body.get('new_cash',0))
    require(not new or simulation and source=='simulated','simulation_only',422)
    if source=='posted':
        new = fresh_cash(funds,trades,refs,day,cfg.get('used',{}))
    elif source=='simulated':
        require(simulation,'simulation_only',422)
        cash += new
    approval = cfg.get('reconciliation',{})
    reconciled = (approval.get('ledger_version')==version and approval.get('day')==day
                  and approval.get('pending') is False)
    available = cash if simulation else amount(approval.get('available',0))
    step = amount(body.get('quantity_step',cfg['quantity_step']))
    require(step==1 or cfg['allow_fractional_shares'])
    require(new<=cash and available<=cash,'cash_limit',422)
    try:
        if old@close+old_cash<=0 and snap['previous_gear'] is None:
            reason,drift='initial_transition',None
        else:
            reason,drift=decide(old,old_cash,close,target,snap['gear'],snap['previous_gear'])
        _,current = decide(q,cash,prices,target,snap['gear'],snap['previous_gear'],new)
    except ValueError:
        raise Problem('invalid_portfolio')
    if reason=='hold' and new:
        reason='cash_fill'
    if reason in ('hold','cash_fill') and any(q[:int(snap['gear'][1])-1]):
        reason='exit'
    batch = fingerprint([snap['snapshot_id'],cfg['revision'],version,market['fingerprint'],
                         market['quality']['fetched_at'],market['generation'],approval,simulation,source,new,step])
    checks = [(market.get('window_closed'), 'window_missed'),
              (day!=snap.get('deferred_to',snap['execution_date']), 'outside_window'),
              (day<cfg['v2_start_date'], 'before_start'),
              (market['quality']['status']!='ready', 'not_ready'),
              (snap.get('execution_status') in ('completed','skipped','exception'), 'closed'),
              (approval.get('pending') is True, 'pending_orders'),
              (not reconciled, 'unreconciled')]
    blocked = next((code for hit,code in checks if hit),None)
    eligible = not simulation and not blocked
    allowed = eligible and reason!='hold'
    output = dict(gear=snap['gear'],decision=reason if simulation or eligible else 'blocked',
                  block_reason=None if simulation else blocked,reason=reason,drift=drift,latest_drift=current,targets=target,threshold=.08,
                  simulation=simulation,execution_allowed=allowed,ledger_version=version,
                  quote_time=market['quality']['fetched_at'],batch_id=batch,
                  snapshot_id=snap['snapshot_id'],revision=cfg['revision'],sell_orders=[],buy_orders=[],
                  reconciled=reconciled,execution_date=snap.get('deferred_to',snap['execution_date']))
    if simulation or allowed:
        output.update(legs(q,cash,prices,target,reason,new,available,step))
        if not output['buy_orders'] and not output['sell_orders']:
            output['execution_allowed']=False
            output['block_reason']='fractional_exit' if output['fragments'] else 'no_affordable_trade'
    return output
