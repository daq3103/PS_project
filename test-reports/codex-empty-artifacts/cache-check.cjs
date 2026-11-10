// Run using docker compose exec -T nextjs node, never print the revalidation secret.
const assert=require('node:assert/strict');
(async()=>{
 const origin='http://127.0.0.1:3000';
 const paths=['/c/thuc-an-hat','/c/phu-kien','/c/abc-khong-co'];
 async function read(path){const r=await fetch(origin+path);return {path,status:r.status,cache:r.headers.get('x-nextjs-cache'),control:r.headers.get('cache-control'),empty:(await r.text()).includes('Chưa có sản phẩm nào trong mục này')};}
 const results=[];for(const p of paths){results.push(await read(p)); let warm; for(let attempt=0;attempt<30;attempt++){warm=await read(p);if(warm.cache==='HIT')break;await new Promise(resolve=>setTimeout(resolve,100));} results.push(warm);}
 assert.equal(results[1].status,200);assert.equal(results[3].status,200);assert.equal(results[5].status,404);
 assert.equal(results[1].cache,'HIT');assert.equal(results[3].cache,'HIT');
 const response=await fetch(origin+'/api/revalidate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:process.env.REVALIDATE_SECRET,tags:['categories']})});
 assert.equal(response.status,200);console.log(JSON.stringify({before:results,revalidate:response.status}));
 const after=[];for(const p of paths)after.push(await read(p));console.log(JSON.stringify({after}));
 assert(after.every(r=>r.cache!=='HIT'),'Cached empty and not-found routes must be invalidated');
 const fs=require('node:fs');const manifest=JSON.parse(fs.readFileSync('.next/prerender-manifest.json','utf8'));
 const category=manifest.dynamicRoutes['/c/[category_slug]'];assert(category);console.log(JSON.stringify({categoryISR:category,rootTTL:manifest.routes['/']?.initialRevalidateSeconds,shopTTL:manifest.routes['/shop']?.initialRevalidateSeconds}));
 console.log('PASS: ISR HIT, 200/404 status, category revalidate invalidates empty and missing pages; no catalog writes.');
})().catch(e=>{console.error(e.message);process.exitCode=1;});
