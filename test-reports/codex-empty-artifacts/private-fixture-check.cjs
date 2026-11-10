const {chromium}=require('/tmp/node_modules/playwright');
const fs=require('node:fs');
const routes=['/account','/account/orders','/account/addresses','/account/community','/account/adoption-requests','/account/rescue','/account/support','/admin/products','/admin/categories','/admin/orders','/admin/inventory-lots','/admin/promotions','/admin/reviews','/admin/community','/admin/community/reports','/admin/community/adoptions','/admin/support','/admin/operations','/admin/rescue','/admin/rescue/coordination','/admin/rescue/finance','/admin/rescue/audit','/admin/codex_test_unknown'];
(async()=>{
 const browser=await chromium.launch({args:['--no-sandbox']});const results=[];
 for(const width of [390,1440]) {
  const context=await browser.newContext({viewport:{width,height:900}});
  await context.addInitScript(()=>localStorage.setItem('petshop:analytics:optout','1'));
  for(const path of routes) {
   const page=await context.newPage(),errors=[];
   page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('404'))errors.push(m.text());});
   await page.goto('http://127.0.0.1:3101'+path,{waitUntil:'networkidle'});
   const tabs=path==='/admin/rescue/coordination'?['Lời nhắn','Lịch hẹn','Xác minh & bàn giao','Người đồng hành','Ca trực','Chăm sóc định kỳ','Kho hiện vật','Ảnh & thông tin bé']:path==='/admin/rescue'?['Hồ sơ bé','Nơi chăm sóc','Công việc','Tin cần hỗ trợ','Hiện vật']:[];
   const emptyTexts=[];
   for(const tab of tabs) {
    const button=page.getByRole('button',{name:tab,exact:true});
    if(await button.count()){await button.click();await page.waitForTimeout(150);emptyTexts.push({tab,text:(await page.locator('main').innerText()).match(/(?:Chưa có|Không có)[^.\n]*/g)});}
   }
   const text=await page.locator('main').innerText();
   const result={path,width,url:new URL(page.url()).pathname,errors,emptyTexts,footer:await page.locator('footer').count(),overflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),alerts:(await page.locator('[role="alert"]').allTextContents()).filter(text=>text.trim()),text:text.slice(0,700)};
   result.pass=!errors.length&&!result.overflow&&!result.alerts.length&&result.footer>0&&result.url===path&&!text.includes('Trang này đang gặp trục trặc');
   if(path==='/account'||path.includes('codex_test_unknown')||path==='/admin/rescue/coordination')await page.screenshot({path:`/artifacts/fixture-${width}-${path.replaceAll('/','_')}.png`,fullPage:true,animations:'disabled'});
   results.push(result);console.log(JSON.stringify(result));await page.close();
  }
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:3101/c/codex_test_failure?q=xyz',{waitUntil:'networkidle'});
  const errorResult={path:'/c/codex_test_failure?q=xyz',width,errorBoundary:await page.getByRole('heading',{name:'Trang này đang gặp trục trặc'}).count(),header:await page.locator('header').count(),footer:await page.locator('footer').count(),retry:await page.getByRole('button',{name:'Thử lại',exact:true}).count()};
  errorResult.pass=errorResult.errorBoundary===1&&errorResult.header===1&&errorResult.footer===1&&errorResult.retry===1;
  await page.screenshot({path:`/artifacts/fixture-${width}-upstream-error.png`,fullPage:true,animations:'disabled'});results.push(errorResult);console.log(JSON.stringify(errorResult));await context.close();
 }
 await browser.close();fs.writeFileSync('/artifacts/private-fixture-results.json',JSON.stringify(results,null,2));if(results.some(r=>!r.pass))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
