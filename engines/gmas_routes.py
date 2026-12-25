"""Published routes. Account and frozen archive dispatch."""
import re

from flask import request, jsonify



PERIODS = ('all','1m','3m','1y','1y_roll')
ERAS = ('all','v131','gmas')
SUMMARY = ('all','year','month')
ASSET = re.compile(r'[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z]{1,3})?')
REPORTS = ('gmas/review','gmas/stress-test','archive/v131/meta','archive/v131/signals',
            'archive/v131/signal-history','archive/v131/review','archive/v131/reserve')


def routes():
    for route in ('fund-records','trades','allocation','signals','signal-history','stress-test',
                  'gmas/signals','gmas/settings','gmas/rebalance','gmas/signal-history',*REPORTS,
                  'strategy-review','trade-summary','returns-overview','monthly-returns','version'):
        for era in ERAS if route in ('trade-summary','returns-overview','monthly-returns') else ['all']:
            for period in SUMMARY if route=='trade-summary' else PERIODS if route.endswith('review') else [None]:
                query = ['period='+period] if period else []
                suffix = '-'+period if period else ''
                if era!='all':
                    suffix+='-'+era
                    query.append('era='+era)
                url = '/api/'+route+('?'+'&'.join(query) if query else '')
                yield url,route.replace('/','-')+suffix+'.json'


def register(server):
    app = server.app

    @app.before_request
    def scoped():
        route = request.path.removeprefix('/api/')
        if route.startswith('asset-analysis/') and not ASSET.fullmatch(route.split('/',1)[1]):
            return jsonify(ok=False,error_code='symbol'),400


ACCOUNT = ('trade-summary', 'returns-overview', 'monthly-returns')
COMPAT = ('signals', 'signal-history', 'strategy-review', 'stress-test')


def register_reports(server):
    """Install after the legacy handlers so no GET can trigger old state writes."""
    app = server.app

    def report():
        route = request.path.removeprefix('/api/')
        era = request.args.get('era', 'all')
        period = request.args.get('period', 'all')
        periods = PERIODS if route.endswith('review') else SUMMARY if route == 'trade-summary' else ('all',)
        if period not in periods or era not in (ERAS if route in ACCOUNT else ('all',)):
            return jsonify(ok=False, error_code='period'), 400
        if route in ACCOUNT:
            from . import account_nav
            return jsonify(account_nav.report(server, route, era, period))
        from . import m4_review
        return jsonify(m4_review.report(server, route, period))

    for route in REPORTS:
        app.add_url_rule('/api/'+route, route, report)
    for route in ACCOUNT + COMPAT:
        endpoint = 'api_' + route.replace('-', '_')
        assert endpoint in app.view_functions, endpoint
        app.view_functions[endpoint] = report
