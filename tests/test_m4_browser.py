"""Offline M4 browser paths backed by Flask and the actual static projection."""
import os
from pathlib import Path
from urllib.parse import urlsplit
import pytest
from test_gmas_m2 import env, ROOT, live, server
from engines.gmas_routes import routes
from engines.gmas_public import sanitize


@pytest.mark.parametrize('width', [390,1366])
@pytest.mark.parametrize('cloud', [False,True])
def test_m4_ui(env, width, cloud):
    pw = pytest.importorskip('playwright.sync_api')
    deps = Path(os.environ['GMAS_UI_DEPS'])
    feed, client, directory = env
    live.write(server.FUND_FILE,[dict(date='2024-01-02',amount=876543,note='PRIVATE')])
    live.write(server.MODEL_STATE_FILE,dict(gmas=dict(v2_start_date='2025-01-02')))
    live.write(server.SIGNAL_HISTORY_FILE,dict(entries=[dict(date='2024-12-31',S=2,backfilled=False)]))
    if width==1366:
        live.fetch(directory,feed,feed.now)
    origin = 'https://fixture.github.io' if cloud else 'http://localhost:1001'
    urls = {name:url for url,name in routes()}
    errors, calls = [], []
    broken = False
    def payload(url, data):
        if broken and '/returns-overview' in url:
            data['cards']['since']['pct'] = 12345
        if broken and '/gmas/review' in url:
            data['real_twr'] = None
        if width == 390 and '/gmas/stress-test' in url:
            return dict(status='unavailable')
        return data
    def serve(route):
        req = route.request
        url = urlsplit(req.url)
        path = url.path
        if 'tailwindcss.com' in req.url or 'chart.js@' in req.url:
            return route.fulfill(path=deps/('tail.js' if 'tailwind' in req.url else 'chart.js'))
        if not req.url.startswith(origin):
            return route.abort()
        calls.append((req.method,path))
        if path in ('/','/js/main.js') or path.startswith('/data/backtest/'):
            return route.fulfill(path=ROOT/(path[1:] or 'index.html'))
        name = path.split('/')[-1]
        if cloud and name in urls:
            data = sanitize(name,payload(urls[name],client.get(urls[name]).json))
            assert sanitize(name,data)==data
            return route.fulfill(json=data)
        if not cloud and path.startswith('/api/'):
            url_path = req.url[len(origin):]
            result = client.get(url_path)
            return route.fulfill(status=result.status_code,json=payload(url_path,result.json))
        return route.abort()
    with pw.sync_playwright() as engine:
        browser=engine.chromium.launch(channel='chrome',args=['--disable-background-networking'])
        page=browser.new_page(viewport=dict(width=width,height=880))
        page.set_default_timeout(12000)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/*',serve)
        def check(label):
            assert not errors,errors
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),label
            page.screenshot(path=deps/f'm4-{label}-{width}-{cloud}.png')
        page.goto(origin+'/#returns')
        page.wait_for_selector('#accountStatus:has-text("分界日")')
        broken = True
        page.select_option('#accountEra','v131')
        page.wait_for_selector('#accountStatus:has-text("数据待核实")')
        for selector in ('#returnsCards','#chartReturns','#monthlyHeatBlock','#top3DrawdownBlock'):
            assert not page.locator(selector).is_visible()
        check('pending')
        broken = False
        for era in ('gmas','all'):
            page.select_option('#accountEra',era)
            page.wait_for_selector('#accountStatus:has-text("日末")')
        assert page.locator('#returnsCards').is_visible()
        check('returns')
        page.evaluate("location.hash='review/archive'")
        page.wait_for_selector('#gmReview:has-text("2024-12-31")')
        for period in ('10y','20y','30y'):
            page.click(f'[data-bt-period="{period}"]')
            page.wait_for_function("p=>performance.getEntriesByType('resource').some(r=>r.name.includes(p+'-nav.json'))",arg=period)
        check('archive')
        page.click('[data-review-main="backtest"]')
        page.wait_for_selector('#gmFlow')
        page.select_option('#gmFlow',index=1)
        page.wait_for_selector('#gmFamilyChart')
        check('family')
        page.go_back()
        page.wait_for_selector('#gmReview:has-text("信号时间线")')
        page.click('[data-review-main="stress"]')
        expected = '联合路径分布' if width==1366 else '缺少'
        page.wait_for_selector(f'#reviewStressPanel:has-text("{expected}")')
        check('stress')
        page.click('[data-review-main="live"]')
        page.wait_for_selector('#gmReview:has-text("账户 TWR")')
        broken = True
        page.click('[data-rp="1m"]')
        page.wait_for_selector('#gmReview:has-text("数据待核实")')
        page.wait_for_selector('#gmReview:has-text("未知")')
        check('live')
        page.evaluate("location.hash='history/trades'")
        page.select_option('#tradeEra','gmas')
        check('ledger')
        if cloud:
            assert all(m=='GET' and not p.startswith('/api/') for m,p in calls)
            for secret in ('PRIVATE','876543'):
                assert secret not in page.content()+page.evaluate('JSON.stringify(localStorage)')
        browser.close()
