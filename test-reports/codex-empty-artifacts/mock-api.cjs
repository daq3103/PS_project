// Isolated, read-only fixture server. Never receives or forwards production credentials.
const http=require('node:http');
const user={id:'00000000-0000-4000-8000-000000000001',full_name:'codex_test_owner',email:'codex_test_owner@example.invalid',role:'owner',totp_enabled:true,staff_permissions:[]};
const emptyWorkspace=Object.fromEntries(['saved_animals','animals','locations','reports','tasks','cases','staff','adoption_posts','applications','partners','appointments','shifts','schedules','needs','pledges','slots','support_threads','funds','entries','expenses','campaigns','refunds','events','consents'].map(k=>[k,[]]));
let codexTestBrokenProducts=false;
http.createServer(async(req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 res.setHeader('Content-Type','application/json');
 if(req.method!=='GET') {res.statusCode=405;res.end('{}');return;}
 if(path==='/codex_test_control'){codexTestBrokenProducts=new URL(req.url,'http://localhost').searchParams.get('broken')==='1';res.end('{}');return;}
 let data=[];
 if(path==='/api/v1/admin/catalog/products'&&codexTestBrokenProducts)data={};
 else if(path==='/api/v1/auth/me')data={user,admin_verified:true,csrf_token:null};
 else if(path.startsWith('/api/v1/categories/by-slug/codex_test_failure')) {res.statusCode=503;data={detail:'Hệ thống đang bận.'};}
 else if(['/api/v1/community/config','/api/v1/community/pet-options','/api/v1/community/locations','/api/v1/shop/navigation'].includes(path)) {
  const upstream=await fetch('http://127.0.0.1:8000'+path);data=await upstream.json();
 }
 else if(/\/(workspace|coordination|finance|contributions)$/.test(path))data=emptyWorkspace;
 else if(path==='/api/v1/admin/operations')data={cases:[],jobs:[]};
 else if(path==='/api/v1/rescue/config')data={donations_enabled:false};
 else if(path==='/api/v1/cart')data={items:[],item_count:0,total:0,subtotal:0};
 res.end(JSON.stringify(data));
}).listen(3102,'127.0.0.1',()=>console.log('codex_test read-only mock API ready on 3102'));
