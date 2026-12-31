'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {apiRequest} from '@/lib/api';
import {zh} from '@/lib/labels';
import {useMe} from '@/lib/useMe';
import {canSee} from '@/lib/access';
export default function Overview(){
  const [d,setD]=useState<any>(null),[error,setError]=useState('');
  const me=useMe();const allowed=canSee(me,'/admin/analytics');
  useEffect(()=>{if(allowed)apiRequest('/admin/analytics').then(setD).catch(e=>setError(e.message))},[allowed]);
  return <><div className="eyebrow">OVERVIEW</div><h1 className="admin-title">營運總覽</h1>
    {error&&<div className="notice">{error}</div>}
    {me&&!allowed&&<p className="muted">請從上方或側邊選單進入你負責的功能。</p>}
    {d&&<><div className="stats">{[['訂單數',d.orderCount],['已收款',`NT$ ${d.confirmedPaymentAmount.toLocaleString()}`],['會員數',d.memberCount],['商品數',d.productCount]].map(([k,v])=><div className="stat" key={k}><div className="stat-label">{k}</div><div className="stat-value">{v}</div></div>)}</div>
      <div className="panel"><h3>最近訂單</h3>{d.recentOrders.map((o:any)=><div className="rowline" key={o.orderNo}><b>{o.orderNo}</b><span>NT$ {o.total.toLocaleString()}｜{zh(o.status)}</span></div>)}<Link className="btn" href="/admin/orders">查看全部訂單</Link></div></>}
  </>}
