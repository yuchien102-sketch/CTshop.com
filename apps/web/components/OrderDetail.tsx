'use client';
import {useState} from 'react';
import {apiRequest} from '@/lib/api';
/** 點一下展開完整明細與客人上傳的圖片，再點一下收回 */
export default function OrderDetail({orderId,label}:{orderId:string;label:string}){
  const [d,setD]=useState<any>(null),[error,setError]=useState('');
  const nt=(n:number)=>`NT$ ${n.toLocaleString()}`;
  return <details className="order-detail" onToggle={e=>{if(e.currentTarget.open)apiRequest(`/admin/orders/${orderId}/breakdown`).then(r=>{setD(r);setError('')}).catch(x=>setError(x.message))}}>
    <summary>{label}（明細）</summary>
    {error&&<p className="notice">{error}</p>}
    {d&&<div><p>購買品項：{d.items.map((i:any)=><b key={i.id} style={{display:'block'}}>{i.productName} x{i.quantity}</b>)}</p>
      <p>總金額：{nt(d.subtotal)}</p><p>使用餘額：{nt(d.balanceUsed)}</p>
      <p>使用優惠券：{d.coupon?`${d.coupon.code}（${nt(d.coupon.amount)}）`:'未使用'}</p>
      {d.pointsDiscount>0&&<p>點數折抵：{nt(d.pointsDiscount)}</p>}{d.roundOff>0&&<p>抹零：{nt(d.roundOff)}</p>}
      <p><b>應付金額：{nt(d.payable)}</b></p>
      <p>明細圖片：</p>{d.images.length?d.images.map((src:string,n:number)=><img key={n} src={src} alt="付款憑證"/>):<p className="muted">客人沒有上傳圖片</p>}</div>}
  </details>;
}
