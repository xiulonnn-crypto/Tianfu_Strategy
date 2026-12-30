"""GMAS-008 — synthetic ledger, no account or market access."""
import os
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from engines.gmas_orders import ledger
from engines.gmas_public import sanitize
from test_gmas_m2 import env, server, ROOT

BUY = dict(date='2027-01-04', symbol='QLD', action='买入', type='再平衡', price=50,
           shares=10, commission=0.35, batch_id='B01', signal_month='2026-12',
           strategy='gmas', rebalance_reason='gear_change')


def test_linked_batch(env):
    _, client, _ = env
    post = client.post
    assert post('/api/trades', json={'rows':[BUY,dict(BUY,symbol='BOXX')]}).status_code == 200
    orig_ids = [r['id'] for r in client.get('/api/trades').json]
    assert len(set(orig_ids)) == 2 and all(i.startswith('t_') for i in orig_ids)
    assert post('/api/trades/update', json=dict(BUY,index=1,symbol='BOXX',shares=5)).status_code == 200
    rows = client.get('/api/trades').json
    assert [r['id'] for r in rows] == orig_ids
    assert [{k:v for k,v in r.items() if k!='id'} for r in rows] == [BUY,dict(BUY,symbol='BOXX',shares=5)]
    assert server.compute_pure_cash_position(rows, []) == -750.70
    assert ledger(rows, [dict(date='2027-01-04',amount=1000)], '2027-01-04')[1] == pytest.approx(249.30)
    for row in sanitize('trades.json', rows):
        assert row['type']=='再平衡' and row['price']==50 and row['shares'] is row['commission'] is None
        assert 'batch_id' not in row and 'signal_month' not in row and 'id' not in row


def test_fund_record_ids_created_and_preserved(env):
    _, client, _ = env
    assert client.post('/api/fund-records', json={'date':'2027-01-04','amount':1000,'note':'init'}).status_code == 200
    created = client.get('/api/fund-records').json
    assert len(created) == 2 and created[0]['id'] == 'ref' and created[1]['id'].startswith('f_')
    fid = created[1]['id']
    assert client.post('/api/fund-records/update', json={'index':1,'date':'2027-01-05','amount':1200,'note':'edited'}).status_code == 200
    assert client.post('/api/fund-records/update', json={'index':0,'date':'2026-12-20','amount':100000,'note':'updated'}).status_code == 200
    updated = client.get('/api/fund-records').json
    assert updated[0]['id'] == 'ref' and updated[0]['note'] == 'updated'
    assert updated[1] == {'id':fid,'date':'2027-01-05','amount':1200.0,'note':'edited'}
    assert all('id' not in row for row in sanitize('fund-records.json', updated))


@pytest.mark.parametrize('change', [
    dict(type='unknown'),dict(type='分红',auto=True),dict(type='合股拆股'),
    dict(shares=0),dict(price='nan'),dict(commission=-1),dict(signal_month='2026-13'),
    dict(rebalance_reason='cash_fill'),dict(action='卖出',type='定投',rebalance_reason='cash_fill'),
    dict(batch_id='<script>'),dict(date='2027-02-29')
])
def test_batch_rejected_atomically(env,change):
    _, client, _ = env
    assert client.post('/api/trades',json={'rows':[BUY,dict(BUY,**change)]}).status_code==400
    assert client.get('/api/trades').json==[]


def test_cash_fill_and_actions(env):
    _,client,_=env
    cash_fill = dict(BUY,type='定投',rebalance_reason='cash_fill')
    assert client.post('/api/trades',json=cash_fill).status_code==200
    rows = client.get('/api/trades').json
    rows.extend(dict(date=day,symbol='QLD',price=50,commission=0,action=side,shares=n,type=t,auto=True)
                for day,t,side,n in [('2027-01-05','分红','买入',1),('2027-01-06','合股拆股','卖出',11),
                                     ('2027-01-06','合股拆股','买入',22)])
    basis=server.compute_cost_basis(rows)['QLD']
    assert basis['shares']==22 and basis['total_cost']==500.35
    assert server.compute_pure_cash_position(rows,[])==-500.35


def test_paste_edit_filtered(env):
    pw=pytest.importorskip('playwright.sync_api')
    deps=Path(os.environ['GMAS_UI_DEPS'])
    _,client,_=env
    origin='http://localhost:1001'
    client.post('/api/trades',json=dict(BUY,date='2026-10-01',symbol='QQQM'))
    errors=[]
    def serve(route):
        req=route.request
        path=urlsplit(req.url).path
        if req.url.startswith(origin) and path in ('/','/js/main.js'):
            return route.fulfill(path=ROOT/(path[1:] or 'index.html'))
        if 'tailwindcss.com' in req.url or 'chart.js@' in req.url:
            return route.fulfill(path=deps/('tail.js' if 'tailwind' in req.url else 'chart.js'))
        if path in ('/api/trades','/api/trades/update','/api/version','/api/gmas/settings','/api/gmas/signal-history'):
            resp=client.post(path,json=req.post_data_json) if req.method=='POST' else client.get(path)
            return route.fulfill(json=resp.json,status=resp.status_code)
        return route.fulfill(json=[] if path=='/api/fund-records' else {})
    with pw.sync_playwright() as engine:
        browser=engine.chromium.launch(channel='chrome')
        page=browser.new_page(viewport={'width':390,'height':880})
        page.route('**/*',serve)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_default_timeout(7000)
        page.goto(origin+'/#history/trades')
        page.wait_for_selector('#tradesTableBody tr[data-index="0"]')
        page.click('#btnSmartPaste')
        page.fill('#smartPasteText','2027-01-04 买入 QLD 50 10股 再平衡 佣金 0.35 批次 B01 信号月 2026-12 换挡\n2027-01-04 BOXX Buy 90 3 再平衡 佣金 1')
        page.click('#btnParseSmartPaste')
        page.click('#btnSubmitSmartPaste')
        page.wait_for_selector('#tradesTableBody tr[data-index="2"]')
        assert {k:v for k,v in client.get('/api/trades').json[1].items() if k!='id'}==BUY
        page.select_option('#tradeEra','gmas')
        assert page.locator('#tradesTableBody tr').count()==2
        page.select_option('#tradeFilterSymbol','BOXX')
        page.click('.btn-trade-edit')
        assert page.input_value('#formTrade [name=type]')=='再平衡'
        page.fill('#formTrade [name=shares]','4')
        page.click('#formTrade [type=submit]')
        page.wait_for_selector('#modalTrade',state='hidden')
        rows=client.get('/api/trades').json
        assert [r['shares'] for r in rows]==[10,10,4] and rows[-1]['type']=='再平衡'
        assert not errors
        browser.close()
