"""One authorized 1000-VU retest; restore before verification and cleanup."""
import json
import pathlib
import subprocess
import time

D = pathlib.Path(__file__).resolve().parent
ROOT = D.parents[2]
ENV = ROOT / '.env'
API = 'ps_project-fastapi-api-1'
NGINX = 'ps_project-nginx-1'

def run(*cmd, output=None, check=True):
    with (D / output).open('w') if output else open('/dev/null', 'w') as f:
        return subprocess.run(cmd, cwd=ROOT, stdout=f, stderr=subprocess.STDOUT, check=check)

def deployed(script, output):
    run('docker', 'cp', str(D / script), API + ':/tmp/' + script)
    run('docker', 'compose', 'exec', '-T', 'fastapi-api', 'python', '/tmp/' + script, output=output)

def ready():
    for _ in range(40):
        r = subprocess.run(['docker','compose','exec','-T','fastapi-api','python','-c',
            'import httpx; assert httpx.get("http://localhost:8000/healthz").status_code == 200'], cwd=ROOT, capture_output=True)
        if r.returncode == 0:
            return
        time.sleep(1)
    raise RuntimeError('API not ready')

original = ENV.read_bytes()
assert not any(l.startswith(b'RATE_LIMIT_ALLOWLIST=') and l.split(b'=',1)[1].strip() for l in original.splitlines())
run('docker','cp', str(ROOT/'test-reports/du-lieu-mau-2026-11-10.json'), API+':/tmp/load-manifest.json')
deployed('integrity.py','integrity-before.json')
image = subprocess.check_output(['docker','inspect',API,'--format','{{.Config.Image}}'],text=True).strip()
network_created = False
try:
    run('docker','network','create','--subnet','10.253.247.0/29','codex_load_net')
    network_created = True
    run('docker','network','connect','--ip','10.253.247.3','codex_load_net',NGINX)
    ENV.write_bytes(original + b'\nRATE_LIMIT_ALLOWLIST=10.253.247.2\n')
    run('docker','compose','up','-d','--no-deps','--force-recreate','fastapi-api',output='recreate-enabled.log')
    ready()
    deployed('probe.py','probe-enabled.json')
    start = str(int(time.time()))
    try:
        run('python3', str(D/'run-load.py'),output='session-load.log')
    finally:
        end = str(int(time.time())+1)
        run('docker','events','--since',start,'--until',end,'--format','{{json .}}',output='docker-events.jsonl')
finally:
    run('docker','stop','-t','2','codex_load_k6',check=False)
    ENV.write_bytes(original)
    run('docker','compose','up','-d','--no-deps','--force-recreate','fastapi-api',output='recreate-restored.log')
    try:
        ready()
        run('docker','compose','exec','-T','fastapi-api','python','-c','from app.core.config import get_settings; assert get_settings().rate_limit_allowlist == ""; print("RATE_LIMIT_ALLOWLIST empty: confirmed")',output='restored-env.txt')
        deployed('probe.py','probe-restored.json')
        if network_created:
            run('docker','run','--rm','--name','codex_load_restore','--network','codex_load_net','--ip','10.253.247.4','-v',str(D)+':/scripts:ro','--entrypoint','python',image,'/scripts/http-restored.py',output='http-restored.json')
    finally:
        run('docker','compose','exec','-T','fastapi-api','python','-m','scripts.cleanup_demo_data','--prefix','codex_load_','--apply',output='cleanup-final.log')
        deployed('cleanup-redis.py','cleanup-redis.json')
        run('docker','cp',str(ROOT/'test-reports/du-lieu-mau-2026-11-10.json'),API+':/tmp/load-manifest.json')
        deployed('integrity.py','integrity-after.json')
        if network_created:
            run('docker','network','disconnect','codex_load_net',NGINX,check=False)
            run('docker','network','rm','codex_load_net',output='network-restored.txt',check=False)
