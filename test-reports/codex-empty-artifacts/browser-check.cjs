const { chromium } = require('/tmp/node_modules/playwright');
const fs = require('node:fs');
const phase = process.argv[2] || 'after';
const routes = [
  ['/c/thuc-an-hat','thuc-an-hat',200,'Chưa có sản phẩm nào trong mục này'],
  ['/c/phu-kien','phu-kien',200,'Chưa có sản phẩm nào trong mục này'],
  ['/c/abc-khong-co','category-404',404,'Chúng tôi chưa tìm thấy'],
  ['/khong-ton-tai','page-404',404,'Chúng tôi chưa tìm thấy'],
  ['/shop','shop',200,'Chưa có sản phẩm để xem'],
  ['/search?q=xyz','search',200,'Không tìm thấy sản phẩm phù hợp'],
  ['/tram-cuu-ho','rescue',200,'Chưa có tin phù hợp'],
  ['/cart','cart',200,'Chưa có sản phẩm trong giỏ'],
];
const extras = [
  ['/','home',200,'Một nơi dành cho'],
  ['/tram-cuu-ho/cac-be','animals',200,'Các hồ sơ đang được cập nhật'],
  ['/tram-cuu-ho/minh-bach','transparency',200,'Chưa có báo cáo được công bố'],
  ['/tram-cuu-ho/abc-khong-co','post-404',null,'Chúng tôi chưa tìm thấy'],
  ['/tram-cuu-ho/be/abc-khong-co','animal-404',null,'Chúng tôi chưa tìm thấy'],
  ['/tram-cuu-ho/a/b','rescue-404',null,'Chúng tôi chưa tìm thấy'],
  ['/account/a/b','account-404',404,'Chúng tôi chưa tìm thấy'],
  ['/p/abc-khong-co','product-404',404,'Chúng tôi chưa tìm thấy'],
  ['/c/thuc-an-hat?pet_type=cat&q=xyz','category-filter',200,'Chưa có sản phẩm nào trong mục này'],
  ['/account','account',200,null],
  ['/account/orders','orders',200,null],
  ['/account/addresses','addresses',200,null],
  ['/admin/khong-ton-tai','admin-anonymous',200,null],
];
(async () => {
  const browser=await chromium.launch({args:['--no-sandbox']});
  const results=[];
  for(const width of [390,1440]) {
    const context=await browser.newContext({viewport:{width,height:width===390?844:1000},locale:'vi-VN'});
    for(const [path,name,status,copy] of [...routes,...(phase==='after'?extras:[])]) {
      const page=await context.newPage(); const errors=[], expected404=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{if(m.type()==='error') (/404/.test(m.text())?expected404:errors).push(m.text());});
      await page.addInitScript(() => localStorage.setItem('petshop:analytics:optout','1'));
      await page.route('**/analytics/**',route=>route.fulfill({status:204}));
      const response=await page.goto('http://127.0.0.1'+path,{waitUntil:'domcontentloaded',timeout:60000});
      await page.waitForTimeout(1800);
      await page.screenshot({path:`/artifacts/${phase}-${width}-${name}.png`,fullPage:true,animations:'disabled',timeout:20000});
      const text=await page.locator('body').innerText();
      const result={path,width,status:response.status(),url:new URL(page.url()).pathname,
        header:await page.locator('header').count(),footer:await page.locator('footer').count(),
        search:await page.locator('form[role="search"]').count(),
        overflow:await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),errors,expected404,
        textPresent:copy?text.includes(copy):true};
      if(phase==='after') result.pass=(!status||result.status===status)&&result.header>0&&result.footer>0&&result.search>0&&!result.overflow&&!errors.length&&result.textPresent;
      results.push(result); console.log(JSON.stringify(result)); await page.close();
    }
    await context.close();
  }
  await browser.close();fs.writeFileSync(`/artifacts/${phase}-results.json`,JSON.stringify(results,null,2));
  if(results.some(r=>r.pass===false))process.exitCode=1;
})();
