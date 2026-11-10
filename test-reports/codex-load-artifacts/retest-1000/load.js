import http from 'k6/http';
import {check, sleep} from 'k6';
import {Rate, Counter} from 'k6/metrics';
const errors=new Rate('operation_errors');
const status=new Counter('statuses');
const catalog=JSON.parse(open('/scripts/catalog-load.json'));
const picture=open('/scripts/images/00.png','b');
export const options={noCookiesReset:true,discardResponseBodies:true,scenarios:{default:{executor:'ramping-vus',startVUs:0,stages:[{duration:'60s',target:1000},{duration:'120s',target:1000}],gracefulStop:'5s'}},thresholds:{http_req_duration:[{threshold:'p(95)<2000',abortOnFail:true,delayAbortEval:'5s'}],operation_errors:[{threshold:'rate<0.01',abortOnFail:true,delayAbortEval:'5s'}]},systemTags:['status','method','name','scenario']};
let initialized=false, username='', password='';
const base='http://10.253.247.3';
const api=base+'/api/proxy';
function pause(){sleep(3+Math.random()*7);}
function req(method,url,body=null,name='page',json=true){
 const csrf=http.cookieJar().cookiesForURL(base).csrf_token?.[0]||'';
 const headers={'X-CSRF-Token':csrf,'Idempotency-Key':`codex_load_${__ENV.RUN}_${__VU}_${__ITER}_${Date.now()}`};
 if(json && body!==null)headers['Content-Type']='application/json';
 const r=http.request(method,url,body!==null&&json?JSON.stringify(body):body,{headers,tags:{name},timeout:'10s',responseType:['cart-add','post-upload'].includes(name)?'text':'none'});
 const ok=r.status>=200&&r.status<400;
 errors.add(!ok);status.add(1,{endpoint:name,code:String(r.status)});check(r,{'HTTP success':()=>ok});
 return r;
}
function visit(path,name){return req('GET',base+path,null,name);}
function auth(){
 if(initialized)return true;
 username=`codex_load_${__ENV.RUN}_${__VU}`;password=`Load!${__ENV.RUN}_${__VU}_pet`;
 let r=req('POST',api+'/api/v1/auth/register',{username,full_name:username,password},'register');pause();if(r.status!==201)return false;
 r=req('POST',api+'/api/v1/auth/login',{username,password},'login');pause();initialized=r.status===200;return initialized;
}
export default function(){
 const role=(__VU-1)%20;const p=catalog.products[Math.floor(Math.random()*catalog.products.length)];
 visit('/','home');pause();
 if(role<16){
  const cat=catalog.categories[Math.floor(Math.random()*catalog.categories.length)];
  visit('/c/'+cat.slug,'category');pause();visit('/p/'+p.slug,'product');pause();
  const words=['hạt','mèo','chó','vòng cổ','pate','sữa tắm','đệm','bóng','cá hồi','cát','dây dắt','vitamin'];
  const q=words[Math.floor(Math.random()*words.length)];visit('/search?q='+encodeURIComponent(q),'search');pause();
  visit('/tram-cuu-ho'+(['','?post_type=lost_pet','?post_type=adoption'][__ITER%3]),'rescue');pause();
 }else if(role<19){
  if(!auth())return;
  visit('/p/'+p.slug,'product');pause();
  let r=req('POST',api+'/api/v1/cart/items',{variant_id:p.variants[0].id,qty:1},'cart-add');pause();
  if(r.status!==200)return;
  const item=r.json().items[0];req('PATCH',api+'/api/v1/cart/items/'+item.id,{qty:2},'cart-update');pause();
  visit('/cart','cart-page');pause();visit('/checkout','checkout-page');pause();
  req('GET',api+'/api/v1/checkout/methods',null,'checkout-methods');pause();
  req('DELETE',api+'/api/v1/cart/items/'+item.id,null,'cart-remove');pause();
 }else{
  if(!auth())return;
  visit('/tram-cuu-ho/dang-tin','post-form');pause();
  let r=req('POST',api+'/api/v1/community/uploads',{file:http.file(picture,'codex_load_pet.png','image/png')},'post-upload',false);pause();
  if(r.status!==200)return;
  req('POST',api+'/api/v1/community/posts',{post_type:'lost_pet',title:`codex_load_${__ENV.RUN}_${__VU}_${__ITER} tìm bé mèo`,description:'Tin giả lập tải, không có ca cứu hộ thật. Số liên hệ giả 0900000000, email demo@example.invalid.',pet_type:'cat',province_id:1,province_name:'Hà Nội',contact_phone:'0900000000',image_upload_ids:[r.json().upload_id]},'post-create');pause();
 }
}
