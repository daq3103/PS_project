"""Real nginx/BFF/API check from a non-allowlisted dedicated test IP."""
import json
import secrets
import uuid
import httpx

base = 'http://10.253.247.3'
run = uuid.uuid4().hex[:12]
codes = []
for user in range(4):
    name = f'codex_load_restore_{run}_{user}'
    password = secrets.token_urlsafe(24)
    with httpx.Client(base_url=base, timeout=20) as client:
        r = client.post('/api/proxy/api/v1/auth/register',json={'username':name,'full_name':name,'password':password})
        assert r.status_code == 201, ('register',r.status_code)
        r = client.post('/api/proxy/api/v1/auth/login',json={'username':name,'password':password})
        assert r.status_code == 200, ('login',r.status_code)
        for attempt in range(3):
            if len(codes) == 11:
                break
            r = client.post('/api/proxy/api/v1/community/posts',headers={
                'X-CSRF-Token':client.cookies.get('csrf_token',''),
                'Idempotency-Key':f'codex_load_restore_{run}_{user}_{attempt}',
                # Nginx must replace this attempted spoof of the old exempt IP.
                'X-Forwarded-For':'10.253.247.2',
            },json={'post_type':'lost_pet','title':name+f'_{attempt} tin kiểm tra',
                'description':'Tin kiểm tra tải, không có thú cưng thật.', 'pet_type':'cat',
                'province_id':1,'province_name':'Hà Nội','contact_phone':'0900000000'})
            codes.append(r.status_code)
assert codes == [201]*10+[429], codes
print(json.dumps({'path':'nginx -> BFF -> API -> Redis','source_ip':'10.253.247.4','attempted_XFF':'10.253.247.2','post_statuses':codes,'expected':'10 created, 11th blocked by IP limit'},indent=2))
