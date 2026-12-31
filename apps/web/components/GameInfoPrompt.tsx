'use client';
import {useCallback,useEffect,useState} from 'react';
import {usePathname} from 'next/navigation';
import {apiRequest} from '@/lib/api';
type Pending={orderId:string;orderNo:string;awm:boolean;filled:boolean;items:string[]};
const blank={loginMethod:'',needVerify:'',account:'',password:'',gameName:'',insuranceSlots:''};
export default function GameInfoPrompt(){
  const path=usePathname();
  const [order,setOrder]=useState<Pending|null>(null),[f,setF]=useState(blank),[error,setError]=useState(''),[later,setLater]=useState<string[]>([]),[busy,setBusy]=useState(false);
  const check=useCallback(async(wanted?:string)=>{
    if(!localStorage.getItem('delta_access_token')||path.startsWith('/admin'))return;
    try{const rows:Pending[]=await apiRequest('/orders/game-info');
      const next=wanted?rows.find(r=>r.orderId===wanted):rows.find(r=>!r.filled&&!later.includes(r.orderId));
      if(next)setOrder(cur=>cur||next);
    }catch{}
  },[path,later]);
  useEffect(()=>{check();const t=setInterval(()=>check(),20000);const open=(e:Event)=>check((e as CustomEvent).detail);window.addEventListener('game-info',open);return()=>{clearInterval(t);window.removeEventListener('game-info',open)}},[check]);
  if(!order)return null;
  const close=()=>{setLater(l=>[...l,order.orderId]);setOrder(null);setF(blank);setError('')};
  async function save(){setBusy(true);setError('');try{await apiRequest(`/orders/${order!.orderId}/game-info`,{method:'POST',body:JSON.stringify({...f,needVerify:f.needVerify===''?null:f.needVerify==='yes'})});close();window.alert('資料已送出');}catch(e){setError(e instanceof Error?e.message:'送出失敗')}finally{setBusy(false)}}
  const set=(k:keyof typeof blank,v:string)=>setF({...f,[k]:v});
  const input=(k:'account'|'password'|'gameName'|'insuranceSlots',label:string)=><label>{label}<input className="field" autoComplete="off" value={f[k]} onChange={e=>set(k,e.target.value)}/></label>;
  return <div className="modal-back"><div className="panel modal game-form" role="dialog" aria-modal="true">
    <h3>請填寫遊戲資料</h3><p className="muted">訂單 {order.orderNo}：{order.items.join('、')}</p>
    <label>登入方式<select className="field" value={f.loginMethod} onChange={e=>set('loginMethod',e.target.value)}><option value="">請選擇</option>{['Garena','Google','Facebook','LINE'].map(m=><option key={m}>{m}</option>)}</select></label>
    <label>是否需要驗證<select className="field" value={f.needVerify} onChange={e=>set('needVerify',e.target.value)}><option value="">請選擇</option><option value="yes">是</option><option value="no">否</option></select></label>
    {input('account',f.loginMethod==='Google'?'郵件':'帳號')}{input('password','密碼')}{input('gameName','遊戲名稱')}{order.awm&&input('insuranceSlots','保險格數')}
    {error&&<p className="notice">{error}</p>}
    <div className="order-actions"><button className="btn primary" disabled={busy} onClick={save}>送出</button><button className="btn" onClick={close}>稍後再填</button></div>
  </div></div>}
