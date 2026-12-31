'use client';
import {useEffect,useState} from 'react';
import {apiRequest} from '@/lib/api';
const when=(v:string)=>new Date(v).toLocaleString('zh-TW');
export default function Raffles(){
  const [rows,setRows]=useState<any[]>([]),[msg,setMsg]=useState('');
  const load=()=>apiRequest('/raffles').then(setRows).catch(e=>setMsg(e.message));
  useEffect(()=>{load()},[]);
  async function enter(id:string){try{await apiRequest(`/raffles/${id}/enter`,{method:'POST'});setMsg('已參加抽獎');load();}catch(e:any){setMsg(e.message)}}
  return <main className="shell" style={{paddingTop:40,paddingBottom:80}}><h1>抽獎活動</h1>{msg&&<div className="notice">{msg}</div>}
    {!rows.length&&<p className="muted">目前沒有抽獎活動。</p>}
    {rows.map(r=>{const open=!r.drawnAt&&new Date(r.closesAt)>new Date(),full=r.mine>=r.perUserLimit;return <div className="panel" style={{marginTop:14}} key={r.id}><h3>{r.title}</h3><p>{r.prize} × {r.quantity}</p><p className="muted">截止 {when(r.closesAt)} · 開獎 {when(r.drawAt)} · 每人 {r.perUserLimit} 次</p>
      {open?<button className="btn primary" disabled={full} onClick={()=>enter(r.id)}>{full?'已參加':'參加抽獎'}{r.perUserLimit>1?`（${r.mine}/${r.perUserLimit}）`:''}</button>:<div className="status">{!r.drawnAt?'已截止，等待開獎':r.won?`恭喜中獎 × ${r.won}，等待客服發放`:r.mine?'未中獎':'已開獎'}</div>}</div>})}
  </main>}
