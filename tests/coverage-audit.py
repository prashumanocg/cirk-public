"""Which parts of each reference solution do the test cases never execute?

Compiles every reference solution natively with LLVM source-based coverage, runs all of
its cases, and lists functions with zero executed regions. A function the tests never reach
is code a student could get wrong without any test noticing. Needs clang, llvm-profdata and
llvm-cov (on macOS through xcrun). threads.h programs are skipped where the C library lacks it.
Usage: python3 tests/coverage-audit.py [--out file.json]
"""
import json, os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
XC = ['xcrun'] if shutil.which('xcrun') else []
def tool(name): return XC + [name]

def activities():
    data = json.load(open(os.path.join(ROOT, 'src/curriculum.json')))
    projects = json.load(open(os.path.join(ROOT, 'src/projects.json')))
    for l in data['lessons']:
        for c in ('task', 'task2', 'practice', 'debug'):
            t = l.get(c)
            if t and t.get('browserMode') == 'browser' and t.get('solution'):
                yield f"{l['id']}:{c}", t['solution'], t.get('testCases') or [{'input': t.get('input', ''), 'expected': t.get('expected', ''), 'exit': 0}]
    for p in projects:
        if p.get('browserMode') == 'browser' and p.get('solution'):
            yield f"{p['id']}:project", p['solution'], p['testCases']

def audit(key, source, cases):
    d = tempfile.mkdtemp()
    try:
        open(f'{d}/main.c', 'w').write(source)
        r = subprocess.run(tool('clang') + ['-std=c17', '-O0', '-fprofile-instr-generate', '-fcoverage-mapping', '-o', f'{d}/main', f'{d}/main.c', '-lm'], capture_output=True, text=True)
        if r.returncode: return {'key': key, 'skipped': r.stderr.splitlines()[0] if r.stderr else 'compile failed'}
        raws = []
        for i, c in enumerate(cases):
            raw = f'{d}/c{i}.profraw'; raws.append(raw)
            subprocess.run([f'{d}/main'], input=c.get('input', ''), capture_output=True, text=True, timeout=10, env=dict(os.environ, LLVM_PROFILE_FILE=raw))
        subprocess.run(tool('llvm-profdata') + ['merge', '-o', f'{d}/all.profdata'] + raws, check=True, capture_output=True)
        out = subprocess.run(tool('llvm-cov') + ['export', f'{d}/main', f'-instr-profile={d}/all.profdata', '-summary-only=false'], capture_output=True, text=True, check=True).stdout
        fns = json.loads(out)['data'][0]['functions']
        unreached = sorted({f['name'].split(':')[-1] for f in fns if f['count'] == 0})
        return {'key': key, 'functions': len(fns), 'unreached': unreached}
    finally:
        shutil.rmtree(d, ignore_errors=True)

if __name__ == '__main__':
    report = [audit(*a) for a in activities()]
    gaps = [r for r in report if r.get('unreached')]
    summary = {'activities': len(report), 'skipped': [r['key'] for r in report if 'skipped' in r], 'withUnreachedFunctions': len(gaps)}
    print(json.dumps(summary, indent=1))
    for r in gaps: print(r['key'], ', '.join(r['unreached']))
    if '--out' in sys.argv: json.dump({'summary': summary, 'activities': report}, open(sys.argv[sys.argv.index('--out') + 1], 'w'), indent=1)
