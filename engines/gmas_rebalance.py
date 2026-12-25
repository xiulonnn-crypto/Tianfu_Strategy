"""Shared close decision and whole-share simulated execution, no account I/O."""
import numpy as np


def decide(qty, cash, prices, target, gear, previous, fresh=0):
    q, p, w = map(lambda a: np.asarray(a, float), (qty, prices, target))
    if (any(a.shape != (5,) for a in (q,p,w)) or not np.isfinite([q,p,w]).all()
            or not np.isfinite([cash,fresh]).all() or not 0 <= fresh <= cash
            or min(q) < 0 or min(p) <= 0 or min(w) < 0 or abs(sum(w)-1)>1e-9
            or w[0] > .4 or gear not in ('G1','G2','G3','G4')):
        raise ValueError('invalid portfolio')
    v = q@p + cash
    if v <= 0:
        raise ValueError('empty portfolio')
    drift = float(abs(w-q*p/v).sum())
    required = int(gear[1])-1
    if any(w[:required]):
        raise ValueError('risk target')
    if previous is None:
        reason = 'initial_transition'
    elif previous != gear:
        reason = 'gear_change'
    elif any(q[:required]):
        reason = 'exit'
    elif drift >= .08-1e-14:
        reason = 'drift'
    else:
        reason = 'cash_fill' if fresh else 'hold'
    return reason, drift


def execute(q, cash, p, w, reason, fresh, fee=.0005):
    """Simulate confirmed sells before spending. Fresh money already in cash."""
    if reason == 'hold':
        return q.copy(), cash, 0., 0.
    if not 0 <= fresh <= cash or fee < 0 or not np.isfinite(p).all() or min(p)<=0:
        raise ValueError('execution inputs')
    v = q@p + cash
    goal = np.floor(v*w/p)
    fill = reason == 'cash_fill'
    held = q.copy() if fill else np.minimum(q, goal)
    sold = (q-held)@p
    cash += sold*(1-fee)
    budget = fresh if fill else cash
    bought = 0.
    for i in np.argsort(-(v*w-held*p), kind='stable'):
        count = min(max(goal[i]-held[i], 0), np.floor(budget/(p[i]*(1+fee))))
        held[i] += count
        bought += count*p[i]
        budget -= count*p[i]*(1+fee)
    # Cap only active purchases. Removing one share also refunds its fee.
    excess = held[0]*p[0] - .4*(v-(sold+bought)*fee)
    if held[0] > q[0] and excess > 0:
        trim = min(held[0]-q[0], np.ceil(excess/(p[0]*(1+.4*fee))))
        held[0] -= trim
        bought -= trim*p[0]
    cash -= bought*(1+fee)
    if cash < -1e-7:
        raise ValueError('overspend')
    return held, max(0.,cash), sold, bought
