
import type { CheckoutResponse } from "./api-client";

type Item = { item_id:string; price:number; quantity:number };
type EventName = "view_item" | "add_to_cart" | "begin_checkout" | "purchase";
export type Providers = { ga4:string; pixel:string; capi:boolean };
const names = {view_item:"ViewContent",add_to_cart:"AddToCart",begin_checkout:"InitiateCheckout",purchase:"Purchase"};
export const consentKey = "pethome:measurement:v1";
export function optedOut() {
  try {
    return navigator.doNotTrack==="1" || (navigator as Navigator & {globalPrivacyControl?:boolean}).globalPrivacyControl===true || localStorage.getItem("petshop:analytics:optout")==="1";
  } catch {return true;}
}

type Queue = ((...args:unknown[])=>void) & {queue?:unknown[][]; callMethod?:(...args:unknown[])=>void; loaded?:boolean; version?:string};
const tags = () => window as Window & {fbq?:Queue;_fbq?:Queue;dataLayer?:unknown[];gtag?:Queue};
let pending:string[]=[];
export function flushActions(send:(name:string)=>void){pending.splice(0).forEach(send);}
let config:Providers|undefined;
let activePath="";
let lastView:{path:string;items:Item[];name:EventName}|undefined;
function allowed(){
  try{return !!config && !optedOut() && localStorage.getItem(consentKey)==="yes" && /^\/(?:$|shop$|cart$|checkout$|p\/|c\/)/.test(location.pathname) && !/[?&](token|email|phone|tracking_token|resume|order_id)=/i.test(location.search);}
  catch{return false;}
}
function script(src:string){
  const tag=document.createElement("script"); tag.async=true; tag.src=src;
  document.head.appendChild(tag);
}
export function initTags(data:Providers){
  config=data;
  if(!allowed())return;
  const w=tags();
  if(data.ga4 && !w.gtag){
    w.dataLayer=w.dataLayer||[];
    w.gtag=function(){w.dataLayer!.push(arguments);};
    w.gtag("js",new Date());
    w.gtag("config",data.ga4,{send_page_view:false,page_location:location.origin+location.pathname,page_referrer:"",allow_google_signals:false});
    script("https://www.googletagmanager.com/gtag/js?id="+data.ga4);
  }
  if(data.pixel && !w.fbq){
    const fb:Queue=(...args)=>{if(fb.callMethod)fb.callMethod(...args);else fb.queue!.push(args);};
    fb.loaded=true;fb.version="2.0";fb.queue=[];w.fbq=w._fbq=fb;
    fb("set","autoConfig",false,data.pixel);
    fb("init",data.pixel);
    script("https://connect.facebook.net/en_US/fbevents.js");
  }
  if(activePath!==location.pathname){
    activePath=location.pathname;
    w.gtag?.("event","page_view",{page_location:location.origin+activePath,page_referrer:""});
    w.fbq?.("track","PageView");
    if(lastView?.path===activePath) emit(lastView.name,lastView.items);
  }
}
export function checkoutHeaders():Record<string,string>{
  return allowed() && config?.capi ? {"X-PetHome-Marketing":"yes"} : {};
}
function emit(name:EventName,items:Item[],order?:CheckoutResponse){
  if(!allowed()||!items.length)return;
  const value=order?.total_amount??items.reduce((s,i)=>s+i.price*i.quantity,0);
  const key=order?"ph-purchase-"+order.id:"";
  if(key && localStorage.getItem(key))return;
  const w=tags();
  w.gtag?.("event",name,{currency:"VND",value,items,page_location:location.origin+location.pathname,page_referrer:"",...(order?{transaction_id:order.id}:{})});
  w.fbq?.("track",names[name],{currency:"VND",value,content_type:"product",content_ids:items.map(i=>i.item_id),contents:items.map(i=>({id:i.item_id,quantity:i.quantity,item_price:i.price}))},{eventID:key||crypto.randomUUID()});
  if(key)localStorage.setItem(key,"1");
}
export function measure(name:EventName,items:Item[],order?:CheckoutResponse){
  try{
    if(optedOut()||!items.length)return;
    if(name==="view_item"||name==="begin_checkout")lastView={path:location.pathname,name,items};
    if(name==="add_to_cart"||name==="begin_checkout"){pending.push(name);window.dispatchEvent(new Event("ph:commerce"));}
    emit(name,items,order);
  }catch{/* Tracking failures must never block checkout. */}
}
export function onOrder(order:CheckoutResponse){
  if(["cancelled","returned"].includes(order.status)||order.payment_status==="refunded")return;
  if(order.payment_method!=="cod"&&!["paid","overpaid"].includes(order.payment_status))return;
  measure("purchase",(order.items??[]).filter(i=>!i.parent_item_id).map(i=>({item_id:i.variant_id,price:i.unit_price,quantity:i.qty})),order);
}
