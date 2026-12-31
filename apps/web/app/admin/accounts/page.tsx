'use client';
import {useEffect,useState} from 'react';
import {apiRequest} from '@/lib/api';
export default function Accounts(){
  const [data,setData]=useState<any>({products:[],accounts:[]}),[f,setF]=useState({productId:'',account:'',password:'',loginMethod:''}),[message,setMessage]=useState('');
  async function run(job?:()=>Promise<unknown>){try{if(job)await job();setData(await apiRequest('/admin/account-stock'));setMessage('')}catch(e){setMessage(e instanceof Error?e.message:'操作失敗')}}
  useEffect(()=>{run()},[]);
  const add=()=>run(async()=>{await apiRequest('/admin/account-stock',{method:'POST',body:JSON.stringify(f)});setF({...f,account:'',password:''})});
  return <><h1 className="admin-title">帳號庫存</h1>{message&&<div className="notice">{message}</div>}
    <div className="panel"><div className="form-grid">
      <select value={f.productId} onChange={e=>setF({...f,productId:e.target.value})}><option value="">選擇商品</option>{data.products.map((p:any)=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <textarea rows={4} autoComplete="off" placeholder="整組帳號（直接貼上）" value={f.account} onChange={e=>setF({...f,account:e.target.value})}/>
      <select value={f.loginMethod} onChange={e=>setF({...f,loginMethod:e.target.value})}><option value="">登入方式</option>{['Garena','Google','Facebook','LINE'].map(m=><option key={m}>{m}</option>)}</select>
      <button className="btn primary" onClick={add}>加入庫存</button>
    </div></div>
    <div className="panel">{data.accounts.map((a:any)=><div className="rowline" key={a.id}><span>{data.products.find((p:any)=>p.id===a.productId)?.name}｜{a.account}</span><button className="btn" onClick={()=>window.confirm('刪除這組帳號？')&&run(()=>apiRequest(`/admin/account-stock/${a.id}/remove`,{method:'POST',body:'{}'}))}>刪除</button></div>)}{!data.accounts.length&&<p className="muted">目前沒有庫存帳號。</p>}</div></>;
}
