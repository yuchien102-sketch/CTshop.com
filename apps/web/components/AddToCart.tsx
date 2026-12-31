'use client';
import {useState} from 'react';import {emit,readCart,writeCart} from '@/lib/ui';
export default function AddToCart({productId,max=99}:{productId:string;max?:number}){const [q,setQ]=useState(1);const limit=Math.max(0,Math.min(99,max));
function add(){const c=readCart();const next=(c[productId]||0)+q;if(next>limit){emit('toast','庫存不足');return}c[productId]=next;writeCart(c);emit('toast',`已加入 ${q} 件`)}
return <div className="buy"><span className="stepper"><button type="button" aria-label="減少" disabled={q<=1} onClick={()=>setQ(q-1)}>−</button><b>{q}</b><button type="button" aria-label="增加" disabled={q>=limit} onClick={()=>setQ(q+1)}>+</button></span><button className="btn primary" disabled={!limit} onClick={add}>{limit?'加入購物車':'暫無庫存'}</button></div>}
