"""Check serialized projections and the exact Git objects selected for publication."""
import json
import re
import subprocess
import sys

from .cloud_inputs import digest
from .gmas_public import sanitize
from .gmas_routes import ASSET, routes


def asset_symbols(allocation):
    rows = allocation['rows'] if isinstance(allocation, dict) else allocation
    symbols = []
    for row in rows:
        if row.get('is_pure_cash'):
            continue
        if not ASSET.fullmatch(row['symbol']):
            raise ValueError('invalid symbol')
        if row['symbol'] not in symbols:
            symbols.append(row['symbol'])
    return symbols


def serialized(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False).encode()


def verify(docs):
    expected = {name for _, name in routes()}
    expected.update('asset-analysis-' + s + '.json' for s in asset_symbols(docs['allocation.json']))
    if set(docs) != expected:
        raise ValueError('incomplete batch')
    version = docs['version.json']
    if version.get('batch') != digest({k:v for k,v in docs.items() if k != 'version.json'}):
        raise ValueError('batch mismatch')
    if version.get('gmas') is not True or version.get('schema_version') != 2 or not version.get('updated_at'):
        raise ValueError('invalid version')
    for name, value in docs.items():
        # JSON comparison distinguishes false from 0. Ignore object key ordering.
        if digest(sanitize(name, value)) != digest(value):
            raise ValueError('unexpected public field')


def check_bytes(files):
    docs = {}
    for name, raw in files.items():
        value = json.loads(raw)
        # Enforce the writer's format, including absence of duplicate keys.
        if serialized(value) != raw:
            raise ValueError('noncanonical file')
        docs[name] = value
    verify(docs)


def git(*args):
    return subprocess.check_output(['git', *args], stderr=subprocess.DEVNULL)


def check_git(revision=None):
    # Read blobs directly. Working files may differ from both index and push tip.
    listing = (git('ls-tree', '-rz', revision, '--', 'data') if revision
               else git('ls-files', '--stage', '-z', '--', 'data'))
    files = {}
    for entry in listing.split(b'\0'):
        if not entry:
            continue
        meta, path = entry.decode().split('\t', 1)
        mode, second, third = meta.split()
        if mode != '100644' or (third != '0' if not revision else second != 'blob'):
            raise ValueError('unexpected data mode')
        if re.fullmatch(r'data/backtest/(?:gmas-20y-(?:nav|signals|summary|trades|weights)|v1[.]3[.]1-(?:10|20|30)y-(?:nav|summary|trades))[.]json', path):
            continue
        if not path.startswith('data/computed/'):
            raise ValueError('unexpected data entry')
        files[path[len('data/computed/'):]] = git('cat-file', 'blob', third if revision else second)
    check_bytes(files)


def check_push(tip, prior):
    if not all(re.fullmatch('[0-9a-f]{40}', ref) for ref in (tip, prior)):
        raise ValueError('invalid reference')
    check_git(tip)
    # Also reject a private intermediate snapshot even when the tip removes it.
    base = prior if prior != '0'*40 else 'refs/remotes/origin/main'
    for rev in git('rev-list', '--full-history', base + '..' + tip, '--', 'data').decode().splitlines():
        if rev != tip:
            check_git(rev)


if __name__ == '__main__':
    try:
        if sys.argv[1:] == ['--index']:
            check_git()
        elif len(sys.argv) == 4 and sys.argv[1] == '--push':
            check_push(*sys.argv[2:])
        else:
            raise ValueError('invalid arguments')
    except Exception:
        sys.exit('Public data rejected. Verify the complete sanitized batch before publishing.')
