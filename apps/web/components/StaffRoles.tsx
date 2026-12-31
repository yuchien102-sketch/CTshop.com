'use client';
import {useEffect,useState} from 'react';import {apiRequest} from '@/lib/api';import {useMe} from '@/lib/useMe';
type Role={name:string;perms:string[];members:string[]};
const moduleName:Record<string,string>={products:'商品',orders:'訂單',payments:'付款／退款',finance:'充值／餘額',members:'會員',staff:'員工',purchasing:'採購',suppliers:'供應商',deliveries:'發貨',tickets:'工單',integrations:'串接',payroll:'薪資',service_fees:'客服費',analytics:'統計',marketing:'行銷／抽獎',settings:'設定',audit:'稽核',reviews:'評價'};
const actionName:Record<string,string>={view:'查看',create:'新增',edit:'編輯',delete:'刪除',review:'審核',refunds_view:'看退款',refunds_review:'審退款',topups_view:'看充值',topups_review:'審充值',balance_adjust:'調餘額',points_adjust:'調點數',permissions_view:'看權限',permissions_edit:'改權限',reply:'回覆',manage:'管理',generate:'產生',approve:'核准',features_view:'看功能開關',features_edit:'改功能開關'};
export default function StaffRoles({groups,staff}:{groups:Record<string,string[]>;staff:any[]}){const [roles,setRoles]=useState<Role[]>([]),[ready,setReady]=useState(false),[msg,setMsg]=useState('');const me=useMe();
useEffect(()=>{apiRequest('/admin/roles').then(r=>{setRoles(r);setReady(true)}).catch(e=>setMsg(e.message))},[]);
const set=(i:number,v:Partial<Role>)=>setRoles(old=>old.map((r,n)=>n===i?{...r,...v}:r));
const flip=(l:string[],v:string)=>l.includes(v)?l.filter(x=>x!==v):[...l,v];
const member=(i:number,id:string)=>setRoles(old=>old.map((r,n)=>({...r,members:n===i?flip(r.members,id):r.members.filter(x=>x!==id)})));
const save=()=>apiRequest('/admin/roles',{method:'PATCH',body:JSON.stringify({roles})}).then(r=>{setRoles(r);setMsg('已儲存')}).catch(e=>setMsg(e.message));
if(me?.role!=='OWNER')return null;
return <div className="panel" style={{marginTop:20}}><h3>身分設定（僅最高權限者）</h3><p className="muted">建立身分、勾選能看和能做的事，再指派員工。所有員工的權限都由身分決定，沒有身分的員工看不到任何管理功能。</p>{msg&&<div className="notice">{msg}</div>}
{ready&&<>{roles.map((r,i)=><div className="panel" key={i} style={{marginBottom:12}}><label>身分名稱<input value={r.name} maxLength={30} onChange={e=>set(i,{name:e.target.value})}/></label>
{Object.entries(groups).map(([m,actions])=><div key={m} style={{display:'flex',flexWrap:'wrap',gap:12,margin:'8px 0'}}><b>{moduleName[m]||m}</b>{actions.map(a=><label key={a}><input type="checkbox" checked={r.perms.includes(`${m}.${a}`)} onChange={()=>set(i,{perms:flip(r.perms,`${m}.${a}`)})}/>{actionName[a]||a}</label>)}</div>)}
<div style={{display:'flex',flexWrap:'wrap',gap:12}}><b>指派員工</b>{staff.map(s=><label key={s.id}><input type="checkbox" checked={r.members.includes(s.id)} onChange={()=>member(i,s.id)}/>{s.displayName||s.email}</label>)}</div>
<button type="button" onClick={()=>setRoles(old=>old.filter((_,n)=>n!==i))}>刪除此身分</button></div>)}
<button type="button" onClick={()=>setRoles(old=>[...old,{name:'',perms:[],members:[]}])}>新增身分</button><button type="button" className="primary-btn" onClick={save}>儲存</button></>}</div>}
