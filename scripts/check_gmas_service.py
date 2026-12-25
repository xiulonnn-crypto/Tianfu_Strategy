"""Exercise a disposable copy of the Flask app on loopback, without account files."""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as folder:
    dest = Path(folder)
    shutil.copy(ROOT/'server.py', dest)
    shutil.copytree(ROOT/'engines', dest/'engines', ignore=shutil.ignore_patterns('__pycache__'))
    data = dest/'data'
    data.mkdir()
    for key, value in [('trades', []), ('model_state', {}),
                       ('fund_records', [dict(date='2020-01-01', amount=12345)])]:
        (data/(key+'.json')).write_text(json.dumps(value))
    from http.client import HTTPConnection
    from select import select

    proc = subprocess.Popen([sys.executable, 'server.py'], cwd=dest, stdout=subprocess.PIPE)
    try:
        if not select([proc.stdout], [], [], 30)[0]:
            raise TimeoutError('server startup')
        assert proc.stdout.readline().strip() == b'http://127.0.0.1:1001'
        def read(path):
            conn = HTTPConnection('127.0.0.1', 1001, timeout=10)
            try:
                conn.request('GET', '/api/'+path)
                response = conn.getresponse()
                assert response.status == 200
                return json.load(response)
            finally:
                conn.close()
        version = read('version')
        assert version['gmas'] and version['updated_at']
        a = read('allocation')
        assert a['total_value']==12345 and a['rows'][0]['is_pure_cash'] and a['rows'][0]['pct']==100
        print(version, 'cash 100% PASS')
    finally:
        proc.terminate()
        proc.wait(timeout=10)
