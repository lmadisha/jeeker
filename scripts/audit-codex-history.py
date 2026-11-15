#!/usr/bin/env python3
"""Read local Codex rollouts; emit aggregate metadata, never message contents.
No dependencies, network access, mutations, or automatic invocation.
"""
import argparse
import collections
import json
from pathlib import Path


def scan(path, cutoff):
    meta = None
    calls = collections.Counter()
    repeats = collections.Counter()
    usage = {}
    outputs = large = chars = truncations = compactions = text_chars = large_text = polling_calls = 0
    for line in path.open():
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if row.get('timestamp', '') >= cutoff:
            continue
        q = row.get('payload', {})
        if row['type'] == 'session_meta':
            meta = q
        if not meta:
            continue
        if row['type'] == 'token_usage_record' and q.get('thread_id') == meta['id']:
            if q.get('response_id'):
                usage[q['response_id']] = q.get('usage', {})
        if row['type'] == 'compacted':
            compactions += 1
        if row['type'] != 'response_item':
            continue
        kind = q.get('type', '')
        if kind in ('function_call', 'custom_tool_call'):
            calls[q.get('name', 'unknown')] += 1
            body = str(q.get('arguments', q.get('input', '')))
            polling_calls += q.get('name') in ('wait', 'wait_agent', 'sleep') or any(x in body for x in ('tools.write_stdin(', 'tools.clock__sleep(', 'tools.mcp__codex_app__wait_threads('))
            # Exact repetition is a review signal, not proof of wasted work.
            repeats[(q.get('name'), json.dumps(q.get('arguments', q.get('input')), sort_keys=True))] += 1
        if kind in ('function_call_output', 'custom_tool_call_output'):
            out = q.get('output', '')
            if not isinstance(out, str):
                out = json.dumps(out)
            # Strip native image/audio blocks; their encoded bytes are not text tokens.
            try:
                blocks = json.loads(out)
            except (ValueError, TypeError):
                blocks = None
            text = '\n'.join(b.get('text', '') for b in blocks if isinstance(b, dict) and b.get('type') in ('input_text', 'text')) if isinstance(blocks, list) else out
            text_chars += len(text)
            large_text += len(text) > 10000
            outputs += 1
            chars += len(out)
            large += len(out) > 10000
            truncations += any(x in out.lower() for x in ('output truncated', 'output was truncated', 'output has been truncated', 'output exceeded', 'warning: truncated output'))
    if not meta:
        return None
    totals = {k: sum(u.get(k, 0) for u in usage.values()) for k in ('input_tokens', 'cached_input_tokens', 'output_tokens', 'reasoning_output_tokens')}
    return dict(id=meta['id'], file=path.name, cwd=meta.get('cwd'), source=meta.get('source'),
                calls=sum(calls.values()), tools=dict(calls), outputs=outputs,
                output_characters=chars, text_output_characters=text_chars, text_outputs_over_10000_characters=large_text, polling_call_candidates=polling_calls, outputs_over_10000_characters=large,
                truncation_marker_outputs=truncations, exact_repeat_calls=sum(n-1 for n in repeats.values()),
                compactions=compactions, usage_records=len(usage), usage=totals)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--root', type=Path, default=Path.home()/'.codex')
    p.add_argument('--before', default='2026-11-12T22:40:41.736Z')
    p.add_argument('--limit', type=int, default=30)
    a = p.parse_args()
    rows = []
    for base in ('sessions', 'archived_sessions'):
        for path in (a.root/base).rglob('*.jsonl'):
            if not ('2026-10' in path.name or '2026-11' in path.name):
                continue
            with path.open() as f:
                try:
                    m = json.loads(next(f)).get('payload', {})
                except (ValueError, StopIteration):
                    continue
            if not any(x in m.get('cwd', '') for x in ('lifeguard', 'MaidServSA', 'Job Seeker')):
                continue
            r = scan(path, a.before)
            if r and r['calls']:
                rows.append(r)
    # A moved/archive duplicate is one session, not extra cost.
    unique = {r['id']: r for r in sorted(rows, key=lambda r: r['usage_records'])}
    parents = sorted((r for r in unique.values() if not isinstance(r['source'], dict)), key=lambda r:r['file'], reverse=True)[:a.limit]
    ids = {r['id'] for r in parents}
    children = [r for r in unique.values() if isinstance(r['source'], dict) and r['source'].get('subagent', {}).get('thread_spawn', {}).get('parent_thread_id') in ids]
    for r in parents+children:
        r['project'] = 'Jeeker' if 'Job Seeker' in r['cwd'] else 'MaidServSA' if 'MaidServSA' in r['cwd'] else 'Lifeguard'
        del r['cwd']
    print(json.dumps({'before_utc':a.before,'selection':'Latest substantive top-level sessions in Oct/Nov 2026 for three projects; associated local children separate','parents':parents,'children':children}, indent=2))

if __name__ == '__main__':
    main()
