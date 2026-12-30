"""Restore a single consistent generation of private inputs in temporary storage."""
import base64
import binascii
from datetime import date
import gzip
import hashlib
import json
import os
import subprocess
import sys
import zlib

FILES = {'TRADES_B64': ('trades.json', list),
         'FUND_RECORDS_B64': ('fund_records.json', list),
         'MODEL_STATE_B64': ('model_state.json', dict),
         'GMAS_V131_ARCHIVE_B64': ('gmas_v131_archive.json', dict)}
GZ_PREFIX = 'gz:'
AUTO_GZ_THRESHOLD = 32 * 1024
MAX_SECRET_LEN = 48 * 1024
MAX_DECOMPRESSED_BYTES = 5 * 1024 * 1024


def _decode_bytes(value):
    if not isinstance(value, str):
        raise ValueError('invalid private input')
    try:
        if value.startswith(GZ_PREFIX):
            compressed = base64.b64decode(value[len(GZ_PREFIX):], validate=True)
            dec = zlib.decompressobj(16 + zlib.MAX_WBITS)
            raw = dec.decompress(compressed, MAX_DECOMPRESSED_BYTES + 1)
            if len(raw) > MAX_DECOMPRESSED_BYTES or not dec.eof or dec.unused_data:
                raise ValueError('invalid private input')
            return raw
        return base64.b64decode(value, validate=True)
    except (binascii.Error, zlib.error, ValueError):
        raise ValueError('invalid private input') from None


def _encode_bytes(raw, codec='auto'):
    if codec not in ('auto', 'plain', 'gz'):
        raise ValueError('invalid codec')
    compact = json.dumps(json.loads(raw), ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    if codec == 'gz':
        return GZ_PREFIX + base64.b64encode(gzip.compress(compact, compresslevel=9, mtime=0)).decode()
    plain = base64.b64encode(compact).decode()
    if codec == 'auto' and len(plain) > AUTO_GZ_THRESHOLD:
        return GZ_PREFIX + base64.b64encode(gzip.compress(compact, compresslevel=9, mtime=0)).decode()
    return plain


def _iso_date(value):
    if not isinstance(value, str) or len(value) != 10:
        return False
    try:
        return date.fromisoformat(value).isoformat() == value
    except ValueError:
        return False


def digest(values):
    return hashlib.sha256(json.dumps(values, sort_keys=True).encode()).hexdigest()


def complete_archive(obj):
    from .gmas_routes import PERIODS
    if not isinstance(obj, dict) or obj.get('provisional') is True or not _iso_date(obj.get('cutoff')):
        return False
    reviews = obj.get('review')
    return (isinstance(reviews, dict) and
            all(isinstance(reviews.get(k), dict) and reviews[k] and
                reviews[k].get('status', 'ready') == 'ready' for k in PERIODS) and
            all(isinstance(obj.get(k), dict) and obj[k] for k in ('signals', 'reserve')) and
            isinstance(obj.get('entries'), list) and bool(obj['entries']) and
            all(isinstance(row, dict) and _iso_date(row.get('date')) and
                row['date'] <= obj['cutoff'] for row in obj['entries']))


def pre_cutover_archive(obj):
    return (isinstance(obj, dict) and obj.get('provisional') is True and
            'cutoff' not in obj and
            isinstance(obj.get('entries'), list) and bool(obj['entries']) and
            all(isinstance(row, dict) and _iso_date(row.get('date')) and
                row.get('source', 'recorded') == 'recorded' and
                not row.get('backfilled') for row in obj['entries']))


def decode(values):
    records = {}
    for key, (name, expected) in FILES.items():
        raw = _decode_bytes(values[key])
        obj = json.loads(raw)
        if not isinstance(obj, expected) or (expected is list and
                any(not isinstance(row, dict) for row in obj)):
            raise ValueError('invalid private input')
        if key == 'GMAS_V131_ARCHIVE_B64' and not (complete_archive(obj) or pre_cutover_archive(obj)):
            raise ValueError('missing frozen archive')
        records[name] = raw
    return records


def restore(env, directory):
    for key in (*FILES, 'GMAS_INPUT_DIGEST'):
        if key not in env or not env[key]:
            raise ValueError('missing secret: ' + key)
    values = {key: env.pop(key) for key in FILES}
    if digest(values) != env.pop('GMAS_INPUT_DIGEST'):
        raise ValueError('inconsistent input generation')
    for name, raw in decode(values).items():
        if name == 'gmas_v131_archive.json' and json.loads(raw).get('provisional') is True:
            (directory/'signal_history.json').write_bytes(raw)
        else:
            (directory/name).write_bytes(raw)


def encode(directory, now=None, codec=None):
    from datetime import datetime, timezone
    from .gmas_history import DEFAULTS
    from .gmas_live import NY
    from .gmas_public import sanitize
    selected_codec = codec if codec is not None else (os.environ.get('GMAS_SECRET_CODEC') or 'auto')
    values = {}
    for key, (name, _) in FILES.items():
        if key == 'GMAS_V131_ARCHIVE_B64':
            continue
        values[key] = _encode_bytes((directory/name).read_bytes(), selected_codec)
    state = json.loads(_decode_bytes(values['MODEL_STATE_B64']))
    boundary = (state.get('gmas') or {}).get('v2_start_date') or DEFAULTS['v2_start_date']
    today = str((now or datetime.now(timezone.utc)).astimezone(NY).date())
    archive_path = directory/'gmas_v131_archive.json'
    if archive_path.exists():
        archive_raw = archive_path.read_bytes()
        if not complete_archive(json.loads(archive_raw)):
            raise ValueError('missing frozen archive')
    elif today < boundary and (directory/'signal_history.json').exists():
        # Pre-cutover only: carry pure recorded entries (Option 1A, no backfilled/reconstructed rows).
        book = json.loads((directory/'signal_history.json').read_bytes())
        if not isinstance(book, dict) or not isinstance(book.get('entries'), list):
            raise ValueError('missing frozen archive')
        recorded = [dict(row, backfilled=False, source='recorded') for row in book['entries']
                    if isinstance(row, dict) and _iso_date(row.get('date')) and
                    row['date'] < boundary and not row.get('backfilled') and
                    row.get('source', 'recorded') == 'recorded']
        archive_raw = json.dumps({'version': 1, 'provisional': True, 'entries': recorded},
                                 ensure_ascii=False, separators=(',', ':')).encode()
    else:
        raise ValueError('missing frozen archive')
    values['GMAS_V131_ARCHIVE_B64'] = _encode_bytes(archive_raw, selected_codec)
    # Bind the local confirmed month, never its executions, to the uploaded settings.
    state.pop('_cloud_confirmation',None)
    history = directory/'gmas_signal_history.json'
    if history.exists():
        book = json.loads(history.read_bytes())
        if book['entries']:
            latest = book['entries'][-1]
            public = sanitize('gmas-signal-history.json',
                              dict(entries=[latest],engine_version=latest['engine_version']))
            state['_cloud_confirmation'] = public['entries'][0]
    values['MODEL_STATE_B64'] = _encode_bytes(
        json.dumps(state,ensure_ascii=False,separators=(',',':')).encode(), selected_codec)
    decode(values)
    if any(len(value) > MAX_SECRET_LEN for value in values.values()):
        raise ValueError('secret size limit')
    return dict(values, GMAS_INPUT_DIGEST=digest(values))


def upload(directory, gh, codec=None):
    # Publish the consistency marker last. Partial uploads fail closed.
    encoded = encode(directory, codec=codec)
    for key, value in encoded.items():
        subprocess.run([gh,'secret','set',key],input=value.encode(),check=True)
    return encoded


if __name__ == '__main__':
    from pathlib import Path
    try:
        encoded = upload(Path('data'),sys.argv[1])
        for key, value in encoded.items():
            if key in FILES:
                mode = 'gz' if value.startswith(GZ_PREFIX) else 'plain'
                print(f'Synced {key}: {len(value)}/{MAX_SECRET_LEN} B ({mode})', file=sys.stderr)
    except Exception:
        sys.exit('同步失败，请检查冻结归档、输入大小及 GitHub 权限。')
