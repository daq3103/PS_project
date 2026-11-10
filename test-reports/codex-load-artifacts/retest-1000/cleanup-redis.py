"""Delete only named test keys and the dedicated test IP counter."""
import asyncio
import json
from app.core.redis import redis_cache, redis_queue

async def main():
    result = {}
    for label, client in [('cache', redis_cache), ('queue', redis_queue)]:
        keys = []
        async for key in client.scan_iter(count=200):
            if 'codex_load_' in key or key == 'community:post:ip:10.253.247.4':
                keys.append(key)
        if keys:
            await client.delete(*keys)
        remaining = 0
        async for key in client.scan_iter(count=200):
            if 'codex_load_' in key or key == 'community:post:ip:10.253.247.4':
                remaining += 1
        result[label] = {'deleted':len(keys), 'remaining':remaining}
        await client.aclose()
    print(json.dumps(result, indent=2))

asyncio.run(main())
