"use client";
import { useEffect,useState } from "react";
import { usePathname } from "next/navigation";
import { type Providers, consentKey, initTags, optedOut } from "@/lib/marketing";

export function MarketingConsent({providers}:{providers:Providers}){
  const path=usePathname();
  const [open,setOpen]=useState(false);
  const [choice,setChoice]=useState("");
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    if(!providers || (!providers.ga4&&!providers.pixel) || optedOut())return;
    const value=localStorage.getItem(consentKey)||"";
    setChoice(value); setVisible(true); setOpen(!value);
    if(value==="yes") initTags(providers);
  },[providers,path]);
  function choose(next:string){
    try{localStorage.setItem(consentKey,next);}catch{return;}
    setOpen(false);setChoice(next);
    if(next==="yes")initTags(providers);
    else if(choice==="yes")location.reload();
  }
  if(!visible||!/^\/(?:$|shop$|cart$|checkout$|p\/|c\/)/.test(path))return null;
  if(!open)return <button className="mx-auto block p-3 text-xs text-ink-muted underline" onClick={()=>setOpen(true)}>Tùy chọn đo lường</button>;
  return <aside aria-label="Tùy chọn đo lường" className="fixed inset-x-3 bottom-24 z-50 mx-auto max-w-lg rounded-2xl border border-line bg-white p-5 text-sm text-ink shadow-xl">
    <strong>Cho phép đo lường hiệu quả quảng cáo?</strong>
    <p className="my-3">Nếu bạn đồng ý, Pet Home dùng cookie và chia sẻ hoạt động mua sắm, mã sản phẩm, mã đơn và giá trị đơn với {[providers.ga4&&"Google Analytics",providers.pixel&&"Meta"].filter(Boolean).join(" và ")}. Bạn vẫn mua hàng được khi từ chối và có thể đổi lựa chọn ở cuối trang.</p>
    <div className="flex gap-3">{[["no","Từ chối"],["yes","Đồng ý"]].map(([v,label])=><button key={v} className="flex-1 rounded-full border border-forest py-2 text-forest" onClick={()=>choose(v)}>{label}</button>)}</div>
  </aside>;
}
