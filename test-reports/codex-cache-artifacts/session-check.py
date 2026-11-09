"""Two temporary accounts; credentials stay in memory, exact account cleanup in finally."""
import http.cookiejar
import json
import secrets
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
D=Path(__file__).resolve().parent
accounts=[];results=[]
def request(opener,path,data=None):
    payload=json.dumps(data).encode() if data is not None else None
    req=urllib.request.Request('http://localhost'+path,data=payload,headers={'Content-Type':'application/json','Origin':'http://localhost'})
    try:r=opener.open(req,timeout=15)
    except urllib.error.HTTPError as e:r=e
    return r,r.read()
try:
    for label in ['a','b']:
        username='cacheqa_'+str(time.time_ns())+'_'+label
        password=secrets.token_urlsafe(24)
        opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        r,body=request(opener,'/api/v1/auth/register',{'username':username,'full_name':username,'password':password})
        assert r.status==201,(r.status,body[:100])
        account={'id':json.loads(body)['id'],'username':username};accounts.append(account)
        r,body=request(opener,'/api/v1/auth/login',{'username':username,'password':password})
        assert r.status==200,r.status
        account['opener']=opener
    for account in accounts*2:
        opener=account['opener'];other=next(x for x in accounts if x['id']!=account['id'])
        for path in ['/api/v1/auth/me','/api/proxy/api/v1/auth/me']:
            r,body=request(opener,path);data=json.loads(body)
            assert r.status==200 and data['user']['id']==account['id'] and other['username'].encode() not in body
            if path.startswith('/api/v1/'):
                assert r.headers.get('X-PetHome-Cache')=='BYPASS'
                assert r.headers.get('Cache-Control')=='private, no-store'
            results.append({'path':path,'session':account['username'][-1],'correct_user':True,'cache':r.headers.get('X-PetHome-Cache')})
        for path in ['/','/shop','/search?q=cache_session','/login','/cart','/admin']:
            r,body=request(opener,path)
            assert r.status==200 and r.headers.get('X-PetHome-Cache')=='BYPASS',(path,r.status)
            assert r.headers.get('Cache-Control')=='private, no-store'
            assert other['username'].encode() not in body
            results.append({'path':path,'session':account['username'][-1],'cache':'BYPASS','no_other_user':True})
    (D/'session-check.json').write_text(json.dumps(results,indent=2))
    print('Two authenticated sessions: isolation and cache bypass passed')
finally:
    # Only delete exact UUID + generated username pairs; no prefix-wide deletion.
    pairs=[{'id':a['id'],'username':a['username']} for a in accounts]
    script='''import asyncio,json,uuid
from sqlalchemy import delete,select
from app.core.database import AsyncSessionLocal
from app.models.user import User
pairs=json.loads(PAIRS)
async def main():
 async with AsyncSessionLocal() as db:
  for p in pairs:
   assert p['username'].startswith('cacheqa_')
   user=await db.get(User,uuid.UUID(p['id']))
   assert user and user.username==p['username'] and user.role=='customer'
   result=await db.execute(delete(User).where(User.id==user.id,User.username==p['username']))
   assert result.rowcount==1
  await db.commit()
  for p in pairs: assert await db.get(User,uuid.UUID(p['id'])) is None
  print(json.dumps({'temporary_accounts_removed':len(pairs)}))
asyncio.run(main())
'''.replace('PAIRS',repr(json.dumps(pairs)))
    result=subprocess.run(['sg','docker','-c','docker exec -i ps_project-fastapi-api-1 python'],input=script,text=True,capture_output=True)
    (D/'session-cleanup.txt').write_text(result.stdout+result.stderr)
    assert result.returncode==0,'Temporary account cleanup failed; inspect session-cleanup.txt'
