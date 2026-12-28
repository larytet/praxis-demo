#!/usr/bin/env python3
"""One summary of a parallel run (scripts/parallel.sh): the Playwright JSON reports of every instance, of UIU-7 and of the
load test. Fails if a report is missing, if a part ran a different number of tests than its list says, or if any test failed.
Usage: summary.py <run dir> <instances>"""
import json, os, sys

run, n = sys.argv[1], int(sys.argv[2])
parts = [(f'instance {i}', f'report-{i}', f'list-{i}.txt') for i in range(1, n + 1)] + [('UIU-7', 'report-uiu7', 'list-uiu7.txt'), ('load', 'report-load', 'list-load.txt')]


def tests(suite, path=()):
    for s in suite.get('suites', []):
        yield from tests(s, path + (s.get('title', ''),))
    for spec in suite.get('specs', []):
        for t in spec.get('tests', []):
            yield spec.get('file', ''), spec.get('line', 0), spec['title'], t.get('projectName', ''), t.get('status', ''), t.get('expectedStatus', 'passed')


ok = True
total = {'expected': 0, 'unexpected': 0, 'flaky': 0, 'skipped': 0}
failed, flaky, known = [], [], []
for name, rep, lst in parts:
    f = os.path.join(run, rep, 'results.json')
    want = sum(1 for _ in open(os.path.join(run, lst))) if os.path.exists(os.path.join(run, lst)) else None
    if not os.path.exists(f):
        print(f'{name}: NO REPORT (the instance did not finish)'); ok = False; continue
    data = json.load(open(f))
    got = {'expected': 0, 'unexpected': 0, 'flaky': 0, 'skipped': 0}
    for file, line, title, proj, status, expect in tests(data):
        got[status] = got.get(status, 0) + 1
        if status == 'unexpected': failed.append(f'[{proj}] {file}:{line} {title}')
        if status == 'flaky': flaky.append(f'[{proj}] {file}:{line} {title}')
        if status == 'expected' and expect == 'failed': known.append(f'[{proj}] {file}:{line} {title}')
    ran = sum(got.values())
    note = '' if want is None or ran == want else f'  RAN {ran} OF {want} LISTED'
    if note: ok = False
    print(f'{name}: {got["expected"]} passed, {got["unexpected"]} failed, {got["flaky"]} flaky, {got["skipped"]} skipped{note}')
    for k in total: total[k] += got.get(k, 0)
listed = sum(1 for _ in open(os.path.join(run, 'list-all.txt')))
ran = sum(total.values())
print(f'ALL: {total["expected"]} passed, {total["unexpected"]} failed, {total["flaky"]} flaky, {total["skipped"]} skipped; {ran} of {listed} tests of the single run')
if ran != listed: ok = False
for t in failed: print('  FAILED ' + t)
for t in flaky: print('  FLAKY  ' + t)
for t in known: print('  KNOWN  ' + t + '  (marked as expected to fail; counted as passed)')
sys.exit(0 if ok and not failed else 1)
