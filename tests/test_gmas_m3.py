"""Isolated browser regression. Set GMAS_UI_DEPS to a cache of index.html CDN scripts."""
import os
from urllib.parse import urlsplit
from pathlib import Path
import pytest
from test_gmas_m2 import env, live, server, pd, ROOT
from engines.gmas_public import sanitize
from engines.gmas_routes import routes

@pytest.mark.parametrize('width',[390,1366])
@pytest.mark.parametrize('cloud',[False,True])
def test_browser(env,width,cloud):
    pw=pytest.importorskip('playwright.sync_api')
    deps=Path(os.environ['GMAS_UI_DEPS'])
    feed,c,d=env
    feed.now=pd.Timestamp('2027-01-04T13:00Z')
    api='/api/gmas/'
    origin='https://fixture.github.io' if cloud else 'http://localhost:1001'
    errors=[]
    calls=[]
    mode=['normal']
    def serve(route):
        request=route.request
        path=urlsplit(request.url).path
        calls.append((request.method,path))
        if request.url.startswith(origin) and path in ('/','/js/main.js'):
            return route.fulfill(path=ROOT/(path[1:] or 'index.html'))
        if 'tailwindcss.com' in request.url or 'chart.js@' in request.url:
            return route.fulfill(path=deps/('tail.js' if 'tailwind' in request.url else 'chart.js'))
        name=path.split('/')[-1].removesuffix('.json')
        if 'asset-analysis' in path:
            if 'BOXX' in path:
                return route.fulfill(json={'error':'无行情'})
            asset=dict(price_series=[dict(date='2026-12-31',close=120)],cost_series=[dict(vwac=111.23)],
                       metrics=dict(current_price=120,avg_cost=111.23,yoc_pct=7.88,max_drawdown_pct=-2))
            return route.fulfill(json=sanitize('asset-analysis-QQQM.json',asset) if cloud else asset)
        if name.startswith('gmas-'):
            path={file:url for url,file in routes()}[name+'.json']
        if path.startswith(api):
            if mode[0]=='error' and path.endswith('signals'):
                return route.fulfill(status=503,json={})
            result=c.post(path,json=request.post_data_json) if request.method=='POST' else c.get(path)
            data=result.json
            if mode[0]=='partial' and path.endswith('/signals'):
                data['quality'].update(status='partial',missing_symbols=['^MOVE'],reasons={'^MOVE':'partial'})
            if mode[0]=='empty':
                if path.endswith('/signals'): data['confirmed']=None
                if path.endswith('/signal-history'): data['entries']=[]
                if path.endswith('/rebalance'): data={'decision':'blocked'}
            if mode[0]=='done' and path.endswith('/signals'):
                data['confirmed']['execution_status']='completed'
            if cloud:
                data=sanitize(name+'.json',data)
            return route.fulfill(status=result.status_code,json=data)
        fixtures={'allocation':dict(data_as_of='2026-12-31',rows=[
            dict(symbol='BOXX',pct=45,amount=450000),dict(symbol='现金',pct=55,amount=550000)]),
            'version':dict(updated_at='2027-01-04T13:00:00Z',schema_version=2,gmas=True),
            'trades':[dict(date='2027-01-04',type='定投',action='买入',symbol='QQQM',price=123.45,shares=765432,commission=98765)]}
        if mode[0]=='cash':
            fixtures['version']['updated_at']='2027-01-04T13:01:00Z'
        if mode[0]=='cash' and name=='allocation':
            fixtures[name]=c.get('/api/allocation').json
        if name in fixtures:
            return route.fulfill(json=sanitize(name+'.json',fixtures[name]) if cloud else fixtures[name])
        return route.fulfill(json=[] if name=='fund-records' else {})
    with pw.sync_playwright() as engine:
        browser=engine.chromium.launch(channel='chrome',args=['--disable-background-networking'])
        page=browser.new_page(viewport={'width':width,'height':880})
        page.set_default_timeout(15000)
        page.route('**/*',serve)
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.clock.install(time=feed.now.to_pydatetime())
        page.goto(origin+'/#signals')
        def wait(selector):
            try: page.wait_for_selector(selector)
            except Exception:
                print(errors,calls,page.locator('body').inner_text()[:450])
                raise
        wait('#gm-signals .hero')
        initial=[p for _,p in calls if p.startswith(('/api/','/data/computed/'))]
        assert len(initial)<19,initial
        print('first signal requests',width,cloud,len(initial))
        signals=page.locator('#gm-signals')
        assert '2026-12-31' in signals.inner_text()
        assert '不可执行' in signals.inner_text()
        def capture(section):
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.screenshot(path=deps/f'{section}-{width}-{cloud}.png',full_page=True)
        assert signals.locator('.dims details').count()==5
        signals.locator('.dims summary').first.click()
        assert 'Q200' in signals.inner_text()
        signals.locator('.dims summary').first.click()
        capture('signals')
        if not cloud:
            page.fill('[name=cash]','150')
            page.click('#gm-preview button')
            wait('#gm-result h3')
            assert '不入账' in signals.inner_text()
            page.fill('[name=available]','5000')
            page.check('#gm-check [type=checkbox]')
            page.click('#gm-check button')
            wait('text=02 买入')
            assert '可按清单' in signals.inner_text()
            live.write(server.TRADES_FILE,[dict(symbol='BOXX',shares=800,price=100,date='2026-12-20',action='买入')])
            page.click('#gm-reload')
            wait('#gm-check')
            assert '不可执行' in signals.inner_text()
            page.fill('[name=available]','5000')
            page.check('#gm-check [type=checkbox]')
            page.click('#gm-check button')
            wait('text=卖出成交入账后')
            live.write(server.TRADES_FILE,[])
            page.click('#gm-reload')
            wait('#gm-check')
            assert '不可执行' in signals.inner_text()
            for state,selector in [('partial','text=^MOVE · partial'),('done','text=已执行'),('empty','text=暂无正式定档'),('error','text=重试')]:
                mode[0]=state
                page.click('#gm-reload')
                wait(selector)
            mode[0]='normal'
            page.click('text=重试')
            wait('#gm-check')
            page.fill('[name=available]','5000')
            page.check('#gm-check [type=checkbox]')
            page.click('#gm-check button')
            wait('text=02 买入')
            page.clock.fast_forward(601000)
            wait('text=清单需刷新')
            page.click('#gm-signals button')
            wait('text=报价失效')
            assert '02 买入' not in signals.inner_text()
        else:
            assert not signals.locator('form,button').count()
            page.evaluate('window.__toggleSensitive()')
            assert page.evaluate('window.__sensitiveHidden')
        def nav(name):
            page.locator(('.mob-tab' if width==390 else '.nav-btn')+f'[data-section="{name}"]').click()
            wait('#section-'+name)
        nav('allocation')
        wait('#gm-allocation table')
        capture('allocation')
        assert page.locator('#gm-allocation tbody tr').count()==6
        assert '45.00%' in page.locator('#gm-allocation').inner_text()
        assert not page.locator('#gm-allocation button:has-text("美元现金")').count()
        assert not page.locator('#gm-allocation tbody tr:last-child button').count()
        assert '45%' in page.locator('.ring').first.get_attribute('style')
        assert '总漂移 145.00%' in page.locator('#gm-allocation').inner_text()
        assert '40%' in page.locator('.ring').last.get_attribute('style')
        page.click('#gm-allocation [data-row="4"]')
        wait('#chartAnalysisPlaceholder:text("无行情")')
        assert any('asset-analysis' in path and 'BOXX' in path for _,path in calls)
        assert all('现金' not in path for _,path in calls)
        page.click('#gm-allocation [data-row="1"]')
        wait('#analysisMetrics:has-text("现价")')
        metrics=page.locator('#analysisMetrics').inner_text()
        assert '120' in metrics and 'undefined' not in metrics
        if cloud:
            assert '持仓成本已隐藏' in metrics and '111.23' not in metrics+page.evaluate('JSON.stringify(localStorage)')
        else:
            assert '111.23' in metrics and '7.88%' in metrics
        capture('cost')
        page.go_back()
        wait('#gm-signals .hero')
        mode[0]='cash'
        page.goto(origin+'/?cash=1#allocation')
        wait('#gm-allocation tbody tr:last-child td:nth-child(2):text("100.00%")')
        assert '总漂移 100.00%' in page.locator('#gm-allocation').inner_text()
        nav('history')
        if cloud:
            wait('text=123.45')
            assert not page.locator('.cloud-hide-col:visible').count()
            for token in ('450000','765432','98765','PRIVATE'):
                assert token not in page.content()+page.evaluate('JSON.stringify(localStorage)')
        nav('review')
        nav('returns')
        if cloud:
            assert all(m=='GET' and not p.startswith('/api/') for m,p in calls)
        assert page.title()=='天府 v2.0 GMAS'
        if cloud:
            source=(ROOT/'js/main.js').read_text()
            api_get=source[source.index('async function apiGet('):source.index('async function apiPost(')]
            assert page.evaluate("""async () => {
                const window={__isCloudMode:true,__cloudDataVersion:'B'};
                const _mapApiToStatic=p=>p, ensureCloudVersion=async()=>{}, _withVersion=p=>p;
                const fetch=async()=>({ok:false});
                let version='A';
                const _ccGetDat=()=>({v:version,d:[1]});
                """+api_get+"""
                const previous=await apiGet('/api/trades');
                version='B';
                return previous===null && (await apiGet('/api/trades'))[0]===1;
            }""")
        assert not errors,errors
        browser.close()
