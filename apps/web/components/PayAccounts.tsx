'use client';
import {emit} from '@/lib/ui';
export type PayAccount={type:'BANK'|'CARDLESS';bankName:string;bankCode:string;account:string;holder:string};
export default function PayAccounts({list=[],only}:{list?:PayAccount[];only?:PayAccount['type']}){
  const copy=(v:string)=>navigator.clipboard?.writeText(v).then(()=>emit('toast','已複製帳號')).catch(()=>emit('toast','請長按帳號複製'));
  return <>{([['CARDLESS','無卡存款'],['BANK','轉帳（匯款）']] as const).filter(([t])=>!only||t===only).map(([t,title])=>{const rows=list.filter(a=>a.type===t);return <div key={t}><h4>{title}</h4>{rows.length?rows.map((a,i)=><div className="acct" key={i}><div><div>{a.bankName}{a.bankCode&&`（${a.bankCode}）`}</div><b>{a.account}</b>{a.holder&&<div className="muted">戶名：{a.holder}</div>}</div><button type="button" className="btn" onClick={()=>copy(a.account)}>複製</button></div>):<p className="muted">尚未設定，請聯絡客服。</p>}</div>})}</>}
