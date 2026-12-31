'use client';
import {useEffect,useState} from 'react';
import {apiRequest} from '@/lib/api';
const empty={title:'',prize:'',quantity:'1',once:true,limit:'5',closesAt:'',drawAt:''};
const when=(v:string)=>new Date(v).toLocaleString('zh-TW');
export default function Raffles(){
  const [rows,setRows]=useState<any[]>([]),[f,setF]=useState(empty),[msg,setMsg]=useState('');
  const load=()=>apiRequest('/admin/raffles').then(setRows).catch(e=>setMsg(e.message));
  useEffect(()=>{load()},[]);
  async function create(){try{await apiRequest('/admin/raffles',{method:'POST',body:JSON.stringify({title:f.title,prize:f.prize,quantity:Number(f.quantity),perUserLimit:f.once?1:Number(f.limit),closesAt:new Date(f.closesAt).toISOString(),drawAt:new Date(f.drawAt).toISOString()})});setF(empty);setMsg('抽獎已建立');load();}catch(e:any){setMsg(e.message||'請填寫時間')}}
  async function delivered(id:string){try{await apiRequest(`/admin/raffles/entries/${id}/delivered`,{method:'PATCH'});load();}catch(e:any){setMsg(e.message)}}
  const input=(label:string,key:'title'|'prize'|'quantity'|'limit'|'closesAt'|'drawAt',type='text')=><label>{label}<input className="field" type={type} value={f[key]} onChange={e=>setF({...f,[key]:e.target.value})}/></label>;
  return <><div className="eyebrow">RAFFLES</div><h1 className="admin-title">抽獎管理</h1>{msg&&<div className="notice">{msg}</div>}
    <div className="panel" style={{maxWidth:760,margin:'20px 0'}}><h3>建立抽獎</h3>{input('活動名稱','title')}{input('獎品','prize')}{input('抽幾份','quantity','number')}
      <label><input type="checkbox" checked={f.once} onChange={e=>setF({...f,once:e.target.checked})}/> 每人一份</label>{!f.once&&input('每人最多參加幾次','limit','number')}
      {input('截止時間','closesAt','datetime-local')}{input('開獎時間','drawAt','datetime-local')}<button className="btn primary" onClick={create}>建立抽獎</button></div>
    {rows.map(r=><div className="panel" style={{marginTop:12}} key={r.id}><b>{r.title}</b>｜{r.prize} × {r.quantity}<div className="muted">參加 {r.entryCount} 次 · 截止 {when(r.closesAt)} · {r.drawnAt?'已開獎':`開獎 ${when(r.drawAt)}`}</div>
      {r.winners.map((w:any)=><div className="rowline" key={w.id}><span>{w.user?.displayName||w.user?.email}{w.user?.discordId?`（Discord ${w.user.discordId}）`:''}</span>{w.deliveredAt?<span className="muted">已發放</span>:<button className="btn" onClick={()=>delivered(w.id)}>標記已發放</button>}</div>)}</div>)}
  </>}
