"""Always restore runtime configuration before cleanup, even when load fails."""
import time
import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[2]
D = pathlib.Path(__file__).resolve().parent
ENV = ROOT / '.env'

def run(*cmd, check=True):
    return subprocess.run(cmd, cwd=ROOT, check=check)

original = ENV.read_bytes()
assert not any(line.startswith(b'RATE_LIMIT_ALLOWLIST=') and line.split(b'=', 1)[1].strip() for line in original.splitlines()), 'Existing exemption must be reviewed'
try:
    ENV.write_bytes(original + b'\nRATE_LIMIT_ALLOWLIST=10.253.247.2\n')
    run('docker', 'compose', 'up', '-d', '--no-deps', '--force-recreate', 'fastapi-api')
    time.sleep(8)
    run('python3', str(D / 'run-load.py'))
finally:
    run('docker', 'stop', '-t', '2', 'codex_load_k6', check=False)
    ENV.write_bytes(original)
    run('docker', 'compose', 'up', '-d', '--no-deps', '--force-recreate', 'fastapi-api')
    with (D / 'restored-env.txt').open('w') as log:
        subprocess.run(['docker', 'compose', 'exec', '-T', 'fastapi-api', 'python', '-c', 'from app.core.config import get_settings; assert get_settings().rate_limit_allowlist == ""; print("RATE_LIMIT_ALLOWLIST empty: confirmed")'], cwd=ROOT, stdout=log, check=True)
    run('docker', 'compose', 'exec', '-T', 'fastapi-api', 'python', '-m', 'scripts.cleanup_demo_data', '--prefix', 'codex_load_', '--apply')
