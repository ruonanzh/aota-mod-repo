"""Run a copied macOS test executable in its own process group; never start Steam."""
import argparse
import os
from pathlib import Path
import signal
import subprocess
import sys

parser = argparse.ArgumentParser()
parser.add_argument('--expect', action='append', required=True, help='Exact required probe result line. Repeatable.')
parser.add_argument('--log', type=Path, required=True)
parser.add_argument('--timeout', type=float, default=30)
parser.add_argument('--load-library', action='append', type=Path, default=[], help='Optional runtime libraries for this test copy.')
parser.add_argument('--allowed-errors', type=Path, help='Reviewed exact ERROR lines for this scenario, one per line.')
parser.add_argument('command', nargs=argparse.REMAINDER)
args = parser.parse_args()
command = args.command[1:] if args.command[:1] == ['--'] else args.command
if not command or args.timeout <= 0 or any(not marker for marker in args.expect):
    parser.error('Supply a command, nonempty probe markers, and a positive timeout.')
guard = Path(__file__).resolve().with_name('libquiet_crash.dylib')
libraries = [guard] + [lib.resolve() for lib in args.load_library]
if not all(lib.is_file() for lib in libraries):
    parser.error('A test library is missing.')
env = {**os.environ, 'DYLD_INSERT_LIBRARIES': ':'.join(str(lib) for lib in libraries)}
with args.log.open('xb') as output:
    child = subprocess.Popen(command, env=env, stdin=subprocess.DEVNULL, stdout=output,
                             stderr=subprocess.STDOUT, start_new_session=True)
    try:
        code = child.wait(timeout=args.timeout)
    except subprocess.TimeoutExpired:
        os.killpg(child.pid, signal.SIGKILL)
        child.wait()
        print(f'FAIL timeout after {args.timeout}s; {args.log}')
        sys.exit(124)
lines = args.log.read_text(errors='replace').splitlines()
allowed = set(args.allowed_errors.read_text().splitlines()) if args.allowed_errors else set()
unexpected = next((line for line in lines if line.startswith('ERROR:') and line not in allowed), None)
reason = ''
if 'QUIET_CHECK armed' not in lines:
    reason = 'test handler did not start'
elif code:
    reason = f'child exit {code}'
elif any(line.startswith(('NATIVE_FAIL ', 'SCRIPT ERROR:', 'CHECK FAIL')) for line in lines):
    reason = 'native, script, or assertion failure'
elif unexpected:
    reason = unexpected
elif any(marker not in lines for marker in args.expect):
    reason = 'required result missing'
print(('FAIL '+reason if reason else 'PASS') + ' | ' + str(args.log))
sys.exit((code if 0 < code < 256 else 1) if reason else 0)
