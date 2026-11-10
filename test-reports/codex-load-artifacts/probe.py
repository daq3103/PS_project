"""HTTP guard integration against live Redis; no database writes or real user keys."""
import asyncio
import json
import uuid
import httpx
from fastapi import FastAPI, Request
from app.core.config import get_settings
from app.core.rate_limit import client_ip, rate_limit_allowlisted
from app.core.redis import redis_cache
from app.modules.community.guards import limit

async def main():
    app = FastAPI()
    tag = 'codex_load_probe_' + uuid.uuid4().hex
    keys = []
    @app.post('/probe')
    async def probe(request: Request):
        user = tag + '_' + str(len(keys))
        keys.extend([f'community:{tag}:user:{user}', f'community:{tag}:ip:{client_ip(request)}'])
        await limit(request, user, tag, 3)
        return {'allowlisted': rate_limit_allowlisted(request), 'ip':client_ip(request)}
    result = {'configured': bool(get_settings().rate_limit_allowlist), 'transport':'HTTP ASGI -> deployed community guard -> live Redis', 'clients':{}}
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app,client=('172.18.0.5',1234)),base_url='http://probe') as client:
            for ip in ['10.253.247.2','10.253.247.4']:
                responses = [await client.post('/probe', headers={'X-Forwarded-For':ip}) for _ in range(12)]
                codes = [r.status_code for r in responses]
                result['clients'][ip] = codes
                expected = [200]*12 if ip=='10.253.247.2' and result['configured'] else [200]*10+[429]*2
                assert codes == expected, (ip,codes)
        print(json.dumps(result,indent=2))
    finally:
        if keys:
            await redis_cache.delete(*set(keys))
        await redis_cache.aclose()
asyncio.run(main())
