import asyncio, json, time, uuid
from datetime import timedelta
import httpx
from sqlalchemy import select, delete
from app.core.database import AsyncSessionLocal
from app.core.encryption import encrypt_secret
import pyotp
from app.models.admin_archive import AdminArchive
from app.core.security import create_access_token
from app.models.user import User, RefreshToken
from app.models.catalog import Category, Product, ProductVariant, ProductImage
from app.models.community import CommunityPost, CommunityAuditLog, CommunityJobOutbox, CommunityReceipt, CommunityNotification
from app.modules.customer.auth_service import issue_session
from app.core.revalidation import _tasks

PREFIX='codex_test_'+uuid.uuid4().hex[:10]
results=[]
async def main():
    owner_id=None; cat_id=None; product_id=None; post_id=None
    async with httpx.AsyncClient(base_url='http://nginx', timeout=15) as public, httpx.AsyncClient(base_url='http://fastapi-api:8000',timeout=15) as admin:
        async def request(method,path,body=None,extra=None):
            r=await admin.request(method,path,json=body,headers=extra)
            assert r.status_code in (200,201,204), (path,r.status_code,r.text[:250])
            return r.json() if r.content else None
        async def wait(name,path,text,present=True,status=200):
            start=time.monotonic()
            while time.monotonic()-start < 9:
                r=await public.get(path)
                if (status is None or r.status_code==status) and (text in r.text)==present:
                    results.append({'check':name,'seconds':round(time.monotonic()-start,2),'status':r.status_code})
                    return
                await asyncio.sleep(.3)
            raise AssertionError((name,r.status_code,'not fresh within 9 seconds'))
        try:
            async with AsyncSessionLocal() as db:
                owner=User(full_name=PREFIX, username=PREFIX,role='owner',is_active=True,totp_enabled=True,totp_secret_encrypted=encrypt_secret(pyotp.random_base32()))
                db.add(owner);await db.flush();owner_id=owner.id
                tokens=await issue_session(db, owner,mfa_verified=True)
                await db.commit()
            admin.headers['Authorization']='Bearer '+tokens['access_token']
            for path in ['/shop','/search?q='+PREFIX,'/api/v1/products','/tram-cuu-ho','/api/v1/community/posts']:
                assert (await public.get(path)).status_code==200
            cat=await request('POST','/api/v1/categories',{'name':PREFIX+'_category','slug':PREFIX,'is_active':True})
            cat_id=uuid.UUID(cat['id'])
            prod=await request('POST','/api/v1/products',{'name':PREFIX+'_product','slug':PREFIX,'category_id':cat['id'],'pet_type':'cat','status':'active','variants':[{'sku':PREFIX,'title':PREFIX,'price':10000,'weight_grams':100}]})
            product_id=uuid.UUID(prod['id'])
            await wait('product create in shop','/shop',PREFIX+'_product')
            await wait('product create in search','/search?q='+PREFIX,PREFIX+'_product')
            await wait('category create','/c/'+PREFIX,PREFIX+'_category')
            await request('PATCH','/api/v1/categories/'+str(cat_id),{'name':PREFIX+'_category_edited'})
            await wait('category edit','/c/'+PREFIX,PREFIX+'_category_edited')
            await request('PATCH','/api/v1/products/'+str(product_id),{'name':PREFIX+'_product_edited'})
            await wait('product edit','/shop',PREFIX+'_product_edited')
            await request('PATCH','/api/v1/products/'+str(product_id),{'status':'hidden'})
            # Category may still show the prefix, so check the edited product title.
            await wait('product hide','/shop',PREFIX+'_product_edited',False)
            await request('PATCH','/api/v1/products/'+str(product_id),{'status':'active'})
            await wait('product republish','/shop',PREFIX+'_product_edited')
            await request('DELETE','/api/v1/admin/records/products/'+str(product_id))
            await wait('product delete','/shop',PREFIX+'_product_edited',False)
            await request('DELETE','/api/v1/admin/records/categories/'+str(cat_id))
            await wait('category delete','/c/'+PREFIX,PREFIX+'_category_edited',False,None)
            post=await request('POST','/api/v1/admin/community/posts',{'post_type':'adoption','title':PREFIX+'_post','pet_type':'cat','province_id':1,'province_name':'codex_test_province','contact_phone':'0900000000'}, {'Idempotency-Key':PREFIX})
            post_id=uuid.UUID(post['id']);slug=post['slug']
            await wait('community create','/tram-cuu-ho/'+slug,PREFIX+'_post')
            await request('PATCH','/api/v1/admin/community/posts/'+str(post_id),{'title':PREFIX+'_post_edited','version':post['version']})
            await wait('community edit pending hidden','/tram-cuu-ho/'+slug,PREFIX+'_post',False,None)
            detail=await request('GET','/api/v1/admin/community/posts/'+str(post_id))
            await request('POST','/api/v1/admin/community/posts/'+str(post_id)+'/moderate',{'action':'approve','version':detail['version']})
            await wait('community edit approved','/tram-cuu-ho/'+slug,PREFIX+'_post_edited')
            detail=await request('GET','/api/v1/admin/community/posts/'+str(post_id))
            await request('POST','/api/v1/admin/community/posts/'+str(post_id)+'/lifecycle',{'action':'close','reason':PREFIX,'version':detail['version']})
            await wait('community close','/tram-cuu-ho/'+slug,'Tin đã kết thúc tiếp nhận.')
            detail=await request('GET','/api/v1/admin/community/posts/'+str(post_id))
            await request('POST','/api/v1/admin/community/posts/'+str(post_id)+'/moderate',{'action':'hide','reason':PREFIX,'version':detail['version']})
            await wait('community hide','/tram-cuu-ho/'+slug,PREFIX+'_post_edited',False,None)
            assert (await public.get('/api/v1/community/posts/'+slug)).status_code==404
            for path in ['/api/revalidate','/api/revalidate/','/api/revalidate%2f']:
                r=await public.post(path,json={'tags':['products']});assert r.status_code==404,(path,r.status_code)
            r=await admin.get('/healthz');assert r.status_code==200
            async with httpx.AsyncClient() as internal:
                r=await internal.post('http://nextjs:3000/api/revalidate',json={'secret':'wrong','tags':['products']})
                assert r.status_code==401
            results.append({'check':'external blocked; internal bad secret rejected','ok':True})
        finally:
            # Delete only exact UUIDs created by this run; never touch existing rows.
            async with AsyncSessionLocal() as db:
                if owner_id: await db.execute(delete(CommunityJobOutbox).where(CommunityJobOutbox.payload['user_id'].astext==str(owner_id)))
                if post_id:
                    for model in [CommunityNotification,CommunityAuditLog,CommunityJobOutbox]:
                        field=getattr(model,'post_id',None)
                        if field is not None: await db.execute(delete(model).where(field==post_id))
                    await db.execute(delete(CommunityReceipt).where(CommunityReceipt.user_id==owner_id))
                    await db.execute(delete(CommunityPost).where(CommunityPost.id==post_id,CommunityPost.title.startswith(PREFIX)))
                if owner_id: await db.execute(delete(AdminArchive).where(AdminArchive.actor_user_id==owner_id))
                if product_id:
                    await db.execute(delete(ProductVariant).where(ProductVariant.product_id==product_id))
                    await db.execute(delete(Product).where(Product.id==product_id,Product.slug==PREFIX))
                if cat_id: await db.execute(delete(Category).where(Category.id==cat_id,Category.slug==PREFIX))
                if owner_id:
                    await db.execute(delete(CommunityJobOutbox).where(CommunityJobOutbox.payload['post_id'].astext==str(post_id)))
                    await db.execute(delete(AdminArchive).where(AdminArchive.actor_user_id==owner_id))
                    await db.execute(delete(RefreshToken).where(RefreshToken.user_id==owner_id))
                    await db.execute(delete(User).where(User.id==owner_id,User.username==PREFIX))
                await db.commit()
            if _tasks: await asyncio.gather(*list(_tasks),return_exceptions=True)
            results.append({'check':'exact test UUID cleanup','prefix':PREFIX,'ok':True})
            print(json.dumps(results,ensure_ascii=False,indent=2),flush=True)
asyncio.run(main())
