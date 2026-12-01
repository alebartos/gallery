"""Resolve rebase conflicts in list-like files: keep the release side, plus the lines this commit itself adds.

Usage: resolve-lists.py <file>... (run during `git rebase`, REBASE_HEAD set). Exit 1 if a file still has markers.
"""
import subprocess
import sys

def added_lines(path: str) -> set[str]:
    diff = subprocess.run(
        ['git', 'diff', 'REBASE_HEAD^', 'REBASE_HEAD', '--', path], capture_output=True, text=True, check=True
    ).stdout
    return {line[1:] for line in diff.splitlines() if line.startswith('+') and not line.startswith('+++')}

def resolve(path: str) -> None:
    ours_added = added_lines(path)
    out, state, theirs = [], None, []
    for line in open(path).read().split('\n'):
        if line.startswith('<<<<<<< '):
            state, theirs = 'head', []
        elif line.startswith('=======') and state == 'head':
            state = 'theirs'
        elif line.startswith('>>>>>>> ') and state == 'theirs':
            out.extend(l for l in theirs if l in ours_added and l not in out[-50:])
            state = None
        elif state == 'theirs':
            theirs.append(line)
        else:
            out.append(line)
    text = '\n'.join(out)
    if '<<<<<<< ' in text:
        sys.exit(f'{path}: unresolved markers')
    open(path, 'w').write(text)

for p in sys.argv[1:]:
    resolve(p)
