"""Positive, typed field projections. Never copy free text into public output."""
from datetime import datetime, date
import math
import re

from .gmas_routes import ASSET, routes, ACCOUNT, COMPAT, REPORTS

N = 'number'
D = 'date'
S = 'symbol'
T = frozenset('定投 投弹 投机 现金管理 分红 合股拆股 再平衡'.split())
P = frozenset('all year month 1m 3m 1y 1y_roll'.split())
G = frozenset('G1 G2 G3 G4'.split())
STATUS = frozenset('ready provisional partial invalid stale confirmed unavailable'.split())


def numbers(names):
    return dict.fromkeys(names.split(),N)


def series(schema):
    return dict.fromkeys('1d 1m 3m 1y 1y_roll since'.split(),schema)


def project(value, rule):
    if rule is None or value is None:
        return None
    if isinstance(rule,dict) and isinstance(value,dict):
        if value and not rule.keys() & value.keys():
            raise ValueError('unrecognized structure')
        return {k:project(value[k],sub) for k,sub in rule.items() if k in value}
    if isinstance(rule,list) and isinstance(value,list):
        return [project(x,rule[0]) for x in value]
    if rule=='timestamp' and value=='':
        return None
    if rule==N and type(value) in (float,int,bool) and math.isfinite(value):
        return value
    if isinstance(value,str):
        if isinstance(rule,frozenset) and value in rule:
            return value
        if rule==D and re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}',value):
            return date.fromisoformat(value).isoformat()
        if rule=='month' and re.fullmatch(r'[0-9]{4}-[0-9]{2}',value):
            date.fromisoformat(value+'-01')
            return value
        if rule=='digest' and re.fullmatch('[a-f0-9]{64}',value):
            return value
        if rule=='label' and re.fullmatch(r'[0-9]{2}-[0-9]{2}',value):
            date.fromisoformat('2000-'+value)
            return value
        if rule=='timestamp' and re.fullmatch(
                r'[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?(?:Z|[+-][0-9]{2}:[0-9]{2})',value):
            datetime.fromisoformat(value.replace('Z','+00:00'))
            return value
        if rule==S and (value=='现金' or ASSET.fullmatch(value.removeprefix('^'))):
            return value
    raise ValueError('invalid public shape')


INDICATORS = numbers('q q20 q50 q200 qex b b50 b200 bex g g50 g200 gex rv rf vxn vix move v15 peak v10 ts d XLY SMH RSP c c20 c63 c100')
SWITCH = numbers('long mid brk gold washout crisis_a crisis_b acute broken bear safe acute_relief bear_mid bear_washout')
SIGNAL = dict(gear=G,weights=[N],switches=SWITCH,indicators=INDICATORS,as_of=D,
              signal_month='month',execution_date=D,revision=N,config_revision=N,
              scenario=frozenset('G1_safe G2_regular G2_rate G3_bear G4_all_bear G4_acute'.split()),
              macro=numbers('vol credit rate breadth score healing shock'))
TRADE = dict(date=D,symbol=S,price=N,action=frozenset(['买入','卖出']),type=T,auto=N,
             shares=None,commission=None,amount=None,gross_dividend_usd=None)
QUOTE = dict(symbol=S,price=N,amount=None,shares=None,change_pct=N)
RETURNS = dict(cards=series(dict(pct=N,mwr_pct=N,usd=None)),
               chart=series(dict(labels=['label'],dates=[D],my=[N],bench=[N],qqq=[N],dca=[N],my_mwrr=[N],
                                 excess_mwrr_minus_dca=N,buy_markers=[dict(idx=N,label='label',date=D,symbol=S,type=T,price_shares=None)])),
               data_as_of=D,risk_free_rate_pct=N,price_fetched_at='timestamp',
               risk_metrics=series(dict(**numbers('max_drawdown_pct sharpe_ratio bench_sharpe_ratio sortino_ratio bench_sortino_ratio calmar_ratio alpha_pct beta'),
                                        drawdown_series=dict(labels=['label'],values=[N]),bench_drawdown_series=dict(labels=['label'],values=[N]))),
               strategy_driver=numbers('total_pct dingtou_pct toundan_pct cash_pct other_pct total_pnl_pct'))
HISTORY = dict(version=N,entries=[dict(date=D,**numbers('S M K R RR signal_M bomb_event bomb_signal_pct backfilled vix qqqm_change_pct qqqm_above_ema200 vix_3y_pctile pe_10y_pctile pe_3y_pctile ema200_deviation_3y_pctile ema20_deviation_3y_pctile qqqm_drop_3y_pctile'))])
REVIEW = dict(period=P,**numbers('discipline_score total_bombs excess_return real_mwrr real_twr dca_return compliance_score max_drift avg_drift qqqm_risk_pct'))
SUMMARY = dict(period=P,trade_count=N,cash_utilization_pct=N)
ASSET_DATA = dict(symbol=S,data_as_of=D,price_series=[dict(date=D,close=N)],
                  metrics=dict(current_price=N,total_shares=None),
                  trade_attribution=[dict(date=D,type=T,type_label=frozenset(["投弹","月投","现金管理"]),buy_price=N,current_price=N,return_pct=N,shares=None,pnl=None)],
                  buy_points=[dict(date=D,price=N,shares=None,type=T)])
OLD = dict(market_overview=[QUOTE],next_dingtou=dict(allocation=[QUOTE]),
           quantile_engine=numbers('qqqm_price qqqm_prev_close qqqm_change_pct qqqm_drop_3y_pctile vix_price vix_3y_pctile qqqm_ema200 qqqm_above_ema200 qqqm_ema20 qqqm_above_ema20 qqqm_low20 tnx_yield iau_price iau_prev_close iau_change_pct pe_10y_pctile pe_3y_pctile ema200_deviation_3y_pctile ema20_deviation_3y_pctile'),
           monthly_signal=numbers('S M'),risk_budget=numbers('RR K R'))
ENGINE=frozenset(['GMAS-family-V1.4'])
RULES = {
    'version':dict(updated_at='timestamp',batch='digest',gmas=N,schema_version=N),
    'fund-records':[dict(date=D,amount=None)],'trades':[TRADE],
    'allocation':dict(total_value=None,risk_total=None,data_as_of=D,
                      rows=[dict(**QUOTE,**numbers('is_cash is_pure_cash pct current_price'))]),
    'trade-summary':SUMMARY,'returns-overview':RETURNS,
    'monthly-returns':dict(rows=[dict(year=N,months=[N],ytd=N)],data_as_of=D,since_date=D),
    'signals':OLD,'signal-history':HISTORY,'strategy-review':REVIEW,
    'stress-test':dict(stress=numbers('loss_pct drawdown_pct portfolio_drawdown_pct'),monte_carlo=dict(
        percentiles=numbers('2.5 10 25 50 75 90 97.5'),ci_95_low=N,ci_95_high=N)),
    'gmas/settings':dict(engine_version=ENGINE,v2_start_date=D,deadband=N,allow_fractional_shares=N,quantity_step=N,revision=N),
    'gmas/signals':dict(monitor=SIGNAL,confirmed=SIGNAL,indicators=INDICATORS,flags=SWITCH,
                        quality=dict(status=STATUS,as_of=D,fetched_at='timestamp')),
    'gmas/signal-history':dict(entries=[SIGNAL],engine_version=ENGINE),
    'gmas/rebalance':dict(decision=frozenset('blocked hold drift gear_change initial_transition exit cash_fill'.split()),
                          gear=G,targets=[N],drift=N,threshold=N),
    'gmas/review':REVIEW,'gmas/stress-test':dict(percentiles=numbers('5 50 95')),
    'archive/v131/meta':dict(cutoff=D,complete=N),'archive/v131/signals':OLD,
    'archive/v131/signal-history':HISTORY,'archive/v131/review':REVIEW,
    'archive/v131/reserve':numbers('count pct'),
}
FILES = {name:url.split('?')[0][5:] for url,name in routes()}


def validate_weights(row,field):
    w=row.get(field)
    if (row.get('gear') not in G or not isinstance(w,list) or len(w)!=5 or
            any(type(x) not in (float,int) or not 0<=x<=1 for x in w)
            or abs(sum(w)-1)>1e-9 or w[0]!=(.4 if row['gear']=='G1' else 0)):
        raise ValueError('invalid allocation')


def validate_record(record):
    validate_weights(record,'weights')
    if (not record.get('as_of') or record['as_of'][:7]!=record.get('signal_month')
            or record.get('execution_date','')<=record['as_of']
            or not record.get('revision') or 'config_revision' not in record):
        raise ValueError('invalid confirmed signal')


def validate(route,out):
    if isinstance(out,list):
        if any(not isinstance(r,dict) or not r for r in out):
            raise ValueError('invalid record')
        return
    if not out:
        raise ValueError('empty response')
    if route=='gmas/signals':
        q=out.get('quality') or {}
        m=out.get('monitor')
        if (not q.get('as_of') or not q.get('fetched_at') or
                q.get('status') not in ('ready','provisional','partial','invalid','stale')
                or not isinstance(m,dict) or 'gear' not in m or 'confirmed' not in out):
            raise ValueError('incomplete monitor')
        if q['status'] in ('ready','provisional') or m['gear'] is not None or 'weights' in m:
            validate_weights(m,'weights')
        if out['confirmed'] is not None:
            validate_record(out['confirmed'])
    if route=='gmas/signal-history':
        if not isinstance(out.get('entries'),list) or not out.get('engine_version'):
            raise ValueError('incomplete history')
        for r in out['entries']:
            validate_record(r)
        months=[r['signal_month'] for r in out['entries']]
        if sorted(set(months))!=months:
            raise ValueError('duplicate history')
    if route=='gmas/settings' and (out.get('deadband')!=.08 or not out.get('engine_version')
                                   or not out.get('v2_start_date')):
        raise ValueError('incomplete settings')
    if route=='gmas/rebalance':
        if not out.get('decision') or out.get('threshold')!=.08:
            raise ValueError('incomplete decision')
        if out['decision']!='blocked' or 'targets' in out:
            validate_weights(out,'targets')


def sanitize(filename,data):
    route = FILES.get(filename)
    if isinstance(data, dict) and data.get('m4') is True:
        if route in ACCOUNT:
            from .account_nav import public
            return public(data)
        if route in COMPAT + REPORTS:
            from .m4_review import public
            return public(route, data)
    if route:
        rule = RULES[route]
    elif (filename.startswith('asset-analysis-') and filename.endswith('.json')
          and ASSET.fullmatch(filename[15:-5])):
        rule = ASSET_DATA
    else:
        raise ValueError('unknown file')
    if route=="allocation" and isinstance(data,list):
        rule=rule["rows"]
    if isinstance(rule,dict):
        rule = dict(rule,status=STATUS,era=frozenset(['all','gmas','v131']))
    out = project(data,rule)
    if out is None or (isinstance(data,dict) and data and not out):
        raise ValueError('unrecognized response')
    validate(route,out)
    if route=='version':
        out.update(edit_delete=False,corp_actions=False,execution_allowed=False)
    if route=='gmas/rebalance':
        out['execution_allowed']=False
    return out
