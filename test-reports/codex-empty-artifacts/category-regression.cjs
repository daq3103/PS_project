// Run inside the frontend checks image with /app mounted to frontend.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('/app/node_modules/typescript');
const React = require('/app/node_modules/react');
const {renderToStaticMarkup} = require('/app/node_modules/react-dom/server');
class ApiError extends Error { constructor(status) {super('API unavailable');this.status=status;} }
const NOT_FOUND = new Error('NEXT_NOT_FOUND');
const calls=[];
let categoryError=404, category=null, navigation=[], productError=false;
const api={
  getCategoryBySlug:async()=>{if(categoryError)throw new ApiError(categoryError);return category;},
  shopNavigation:async()=>navigation,
  listProducts:async q=>{calls.push(q);if(productError)throw new ApiError(503);return [];},
};
function load(file) {
 const module={exports:{}};
 const source=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
 const requireMock=name=>{
  if(name==='@/lib/api-client')return {api,ApiError};
  if(name==='@/lib/catalog-navigation')return load('/app/src/lib/catalog-navigation.ts');
  if(name==='@/lib/seo')return {pageMetadata:(title,description,path)=>({title,description,path})};
  if(name==='@/components/ProductCard')return {ProductCard:()=>null};
  if(name==='next/navigation')return {notFound:()=>{throw NOT_FOUND;}};
  if(name==='next/link')return {__esModule:true,default:({children,href,...props})=>React.createElement('a',{href,...props},children)};
  if(name==='react/jsx-runtime')return require('/app/node_modules/react/jsx-runtime');
  throw new Error('Unexpected dependency '+name);
 };
 vm.runInNewContext(source,{module,exports:module.exports,require:requireMock,URLSearchParams});return module.exports;
}
(async()=>{
 const page=load('/app/src/components/CategoryPage.tsx');
 const props=(slug,sp={})=>({params:Promise.resolve({category_slug:slug}),searchParams:Promise.resolve(sp)});
 for(const slug of ['thuc-an-hat','phu-kien']) {
  const html=renderToStaticMarkup(await page.default(props(slug)));
  assert.match(html,/Chưa có sản phẩm nào trong mục này/); assert.match(html,/<form/);assert.match(html,/href="\/shop"/);
  assert.notEqual((await page.generateMetadata(props(slug))).title,'Không tìm thấy danh mục');
 }
 assert.equal(calls.length,0,'Missing categories must never query unfiltered products');
 navigation=[{href:'/c/codex_test_custom?source=menu',label:'Mục trong menu'}];
 assert.match(renderToStaticMarkup(await page.default(props('codex_test_custom'))),/Mục trong menu/);
 await assert.rejects(page.default(props('abc-khong-co')),e=>e===NOT_FOUND);
 categoryError=503;
 await assert.rejects(page.default(props('thuc-an-hat')),e=>e.status===503,'Outage must reach error boundary');
 categoryError=null;category={slug:'existing',name:'Danh mục có thật'};
 assert.match(renderToStaticMarkup(await page.default(props('existing',{pet_type:'cat',q:'xyz',page:'2'}))),/Chưa có sản phẩm nào/);
 const query=new URLSearchParams(calls.at(-1));assert.equal(query.get('offset'),'48');assert.equal(query.get('category_slug'),'existing');assert.equal(query.get('q'),'xyz');
 productError=true;
 assert.match(renderToStaticMarkup(await page.default(props('existing'))),/Chưa tải được sản phẩm/);
 console.log('PASS: 8 category cases: home links, metadata, custom menu, invalid slug, upstream failure, empty existing category, filters/pagination, product failure. No database writes.');
})().catch(error=>{console.error(error);process.exitCode=1;});
