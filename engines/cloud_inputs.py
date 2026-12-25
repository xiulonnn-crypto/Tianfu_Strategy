"""Restore a single consistent generation of private inputs in temporary storage."""
import base64
import hashlib
import json
import subprocess

FILES = {'TRADES_B64': ('trades.json', list),
         'FUND_RECORDS_B64': ('fund_records.json', list),
         'MODEL_STATE_B64': ('model_state.json', dict),
         'GMAS_V131_ARCHIVE_B64': ('gmas_v131_archive.json', dict)}


def digest(values):
    return hashlib.sha256(json.dumps(values, sort_keys=True).encode()).hexdigest()


def complete_archive(obj):
    from .gmas_routes import PERIODS
    reviews = obj.get('review')
    return (isinstance(reviews, dict) and
            all(isinstance(reviews.get(k), dict) and reviews[k] and
                reviews[k].get('status', 'ready') == 'ready' for k in PERIODS) and
            all(isinstance(obj.get(k), dict) and obj[k] for k in ('signals', 'reserve')) and
            isinstance(obj.get('entries'), list) and bool(obj['entries']) and
            all(isinstance(row, dict) and row.get('date') and
                row['date'] <= obj.get('cutoff', '') for row in obj['entries']))


def decode(values):
    records = {}
    for key, (name, expected) in FILES.items():
        raw = base64.b64decode(values[key], validate=True)
        obj = json.loads(raw)
        if not isinstance(obj, expected) or (expected is list and
                any(not isinstance(row, dict) for row in obj)):
            raise ValueError('invalid private input')
        if key == 'GMAS_V131_ARCHIVE_B64' and not complete_archive(obj):
            raise ValueError('missing frozen archive')
        records[name] = raw
    return records


def restore(env, directory):
    values = {key: env.pop(key) for key in FILES}
    if digest(values) != env.pop('GMAS_INPUT_DIGEST'):
        raise ValueError('inconsistent input generation')
    for name, raw in decode(values).items():
        (directory/name).write_bytes(raw)


def encode(directory):
    values = {key: base64.b64encode((directory/name).read_bytes()).decode()
              for key, (name, _) in FILES.items()}
    # Bind the local confirmed month, never its executions, to the uploaded settings.
    from .gmas_public import sanitize
    state = json.loads(base64.b64decode(values['MODEL_STATE_B64']))
    state.pop('_cloud_confirmation',None)
    history = directory/'gmas_signal_history.json'
    if history.exists():
        book = json.loads(history.read_bytes())
        if book['entries']:
            latest = book['entries'][-1]
            public = sanitize('gmas-signal-history.json',
                              dict(entries=[latest],engine_version=latest['engine_version']))
            state['_cloud_confirmation'] = public['entries'][0]
    values['MODEL_STATE_B64'] = base64.b64encode(
        json.dumps(state,ensure_ascii=False,separators=(',',':')).encode()).decode()
    decode(values)
    if any(len(value)>48*1024 for value in values.values()):
        raise ValueError('secret size limit')
    return dict(values, GMAS_INPUT_DIGEST=digest(values))


def upload(directory, gh):
    # Publish the consistency marker last. Partial uploads fail closed.
    for key, value in encode(directory).items():
        subprocess.run([gh,'secret','set',key],input=value.encode(),check=True)


if __name__ == '__main__':
    from pathlib import Path
    import sys
    try:
        upload(Path('data'),sys.argv[1])
    except Exception:
        sys.exit('同步失败，请检查冻结归档、输入大小及 GitHub 权限。')
