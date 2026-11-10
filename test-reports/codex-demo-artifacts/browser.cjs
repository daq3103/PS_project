const {chromium}=require('/tmp/node_modules/playwright');
const fs=require('node:fs');const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'vi-VN'});
 await context.addInitScript(()=>localStorage.setItem('petshop:analytics:optout','1'));
 const page=await context.newPage();const runtime=[];const bad=[];const checks=[];
 page.on('pageerror',e=>runtime.push({path:new URL(page.url()).pathname,message:e.message}));
 page.on('response',r=>{if(r.status()>=400)bad.push({status:r.status(),url:new URL(r.url()).pathname});});
 // Hard guard against accidentally placing an order or invoking payment.
 await context.route('**/*',async route=>{
  const r=route.request();const p=new URL(r.url()).pathname;
  if(r.method()==='POST' && (/\/checkout$/.test(p)||/\/payments?\//.test(p))){throw new Error('Forbidden order/payment request');}
  await route.continue();
 });
 const username='codex_load_browser_'+Date.now();const password='Demo!'+crypto.randomUUID();
 let r=await context.request.post('http://127.0.0.1/api/proxy/api/v1/auth/register',{data:{username,password,full_name:username}});assert.equal(r.status(),201);await context.clearCookies();
 await page.goto('http://127.0.0.1/login');await page.getByLabel('Tên tài khoản',{exact:true}).fill(username);await page.getByLabel('Mật khẩu',{exact:true}).fill(password);
 await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();await page.waitForURL(u=>u.pathname!='/login');checks.push('Đăng ký API và đăng nhập giao diện');
 const manifest=JSON.parse(fs.readFileSync('/artifacts/../artifacts/catalog-load.json'));
 for(const [path,match,name] of [['/', 'Mới về tại Shop','home'],['/shop',manifest.products[59].name,'shop'],['/c/thuc-an-hat','Hạt gà cho chó trưởng thành','hat'],['/c/phu-kien','Dây dắt phản quang','accessories'],['/tram-cuu-ho','Một mái nhà cho','rescue'],['/tram-cuu-ho/cac-be','Bông','animals']]){
  const response=await page.goto('http://127.0.0.1'+path);assert.equal(response.status(),200);await page.waitForTimeout(800);await page.getByText(match,{exact:false}).first().waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:'/artifacts/desktop-'+name+'.png',fullPage:true,animations:'disabled'});checks.push(path+' dữ liệu mới');
 }
 await page.goto('http://127.0.0.1/c/phu-kien');await page.getByRole('link',{name:/Dây dắt phản quang/}).first().click();
 await page.getByRole('button',{name:'Thêm vào giỏ',exact:true}).first().click();await page.getByText(/Đã thêm/).first().waitFor();
 await page.locator('header').getByRole('link',{name:/^Giỏ hàng/}).click();await page.waitForURL('**/cart');
 await page.locator('input[type=number]').first().fill('2');await page.locator('input[type=number]').first().blur();
 await page.waitForTimeout(1500);await page.screenshot({path:'/artifacts/cart.png',fullPage:true,animations:'disabled'});
 await page.getByRole('link',{name:/Thanh toán/}).first().click();await page.waitForURL('**/checkout');await page.getByRole('button',{name:'Kiểm tra tổng tiền',exact:true}).waitFor();
 await page.screenshot({path:'/artifacts/checkout-before-order.png',fullPage:true,animations:'disabled'});checks.push('Danh mục → sản phẩm → thêm giỏ → sửa số lượng → checkout, dừng trước đặt hàng');
 await page.goto('http://127.0.0.1/tram-cuu-ho/dang-tin');await page.locator('input[name=title]').fill(username+' tìm bé Mướp minh họa');
 await page.locator('textarea[name=description]').fill('Tin kiểm thử giao diện, không có ca cứu hộ thật. Số 0900000000 là số giả, không gọi. demo@example.invalid.');
 await page.locator('select[name=pet_type]').selectOption('cat');await page.locator('select[name=province_id]').selectOption('1');await page.locator('input[name=contact_phone]').fill('0900000000');
 await page.locator('input[type=file]').setInputFiles('/artifacts/images/00.png');await page.getByText('Ảnh đại diện',{exact:true}).waitFor();
 await page.screenshot({path:'/artifacts/post-before-submit.png',fullPage:true,animations:'disabled'});
 const saved=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/community/posts'));
 await page.getByRole('button',{name:'Lưu tin',exact:true}).click();r=await saved;assert.equal(r.status(),201);await page.waitForURL('**/account/community?created=1');const posts=await (await context.request.get('http://127.0.0.1/api/proxy/api/v1/community/me/posts')).json();const post=posts.find(p=>p.title.startsWith(username));assert.ok(post);
 await page.screenshot({path:'/artifacts/post-created.png',fullPage:true,animations:'disabled'});checks.push('Đăng tin có ảnh thành công, chờ duyệt');
 await page.setViewportSize({width:390,height:844});await page.goto('http://127.0.0.1/c/phu-kien');await page.getByText('Dây dắt phản quang',{exact:false}).first().waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.screenshot({path:'/artifacts/mobile-accessories.png',fullPage:true,animations:'disabled'});
 fs.writeFileSync('/artifacts/browser-diagnostics.json',JSON.stringify({username,post_id:post.id,checks,runtime,bad},null,2));assert.deepEqual(runtime,[]);assert.deepEqual(bad,[]);
 fs.writeFileSync('/artifacts/browser-results.json',JSON.stringify({username,post_id:post.id,checks,runtime,bad},null,2));console.log(JSON.stringify({checks,runtime,bad}));await browser.close();
})().catch(e=>{console.error(e.message);process.exit(1);});
