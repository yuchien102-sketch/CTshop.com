'use client';
import {useState} from 'react';
import {emit,readCart,writeCart} from '@/lib/ui';
import Link from 'next/link';
import {art} from '@/lib/product-art';
type P={id:string;name:string;price:number;stock:number;stockDisplay?:string;description?:string|null;imageUrl?:string|null;category?:{name:string}|null};
export default function Catalog({products}:{products:P[]}){
  const [cat,setCat]=useState('全部'),[kw,setKw]=useState('');
  function add(p:P){const c=readCart();const n=(c[p.id]||0)+1;if(n>Math.min(99,p.stock)){emit('toast','庫存不足');return}c[p.id]=n;writeCart(c);emit('toast','已加入 1 件')}
  const cats=['全部',...Array.from(new Set(products.map(p=>p.category?.name).filter(Boolean) as string[]))];
  const list=products.filter(p=>(cat==='全部'||p.category?.name===cat)&&`${p.name}${p.description||''}`.toLowerCase().includes(kw.toLowerCase()));
  return <><input className="field find" type="search" placeholder="搜尋商品" aria-label="搜尋商品" value={kw} onChange={e=>setKw(e.target.value)}/>
    <div className="cats">{cats.map(c=><button key={c} type="button" className={c===cat?'on':''} onClick={()=>setCat(c)}>{c}</button>)}</div>
    {list.map(p=><Link key={p.id} href={`/products/${p.id}`} className={p.stock<=0&&p.stockDisplay!=='HIDE'?'row out':'row'}><div className="glyph" style={art(p).style} aria-hidden="true">{art(p).glyph}</div><div><h3>{p.name}</h3><div className="muted">{p.description}</div><div className="foot"><b>NT$ {p.price.toLocaleString()}</b>{p.stock>0?<button type="button" className="btn" aria-label={`加入購物車：${p.name}`} onClick={e=>{e.preventDefault();e.stopPropagation();add(p)}}>加入</button>:<span className="muted">暫無庫存</span>}</div></div></Link>)}
    {!list.length&&<p className="muted">找不到符合的商品，換個關鍵字試試。</p>}</>;
}
