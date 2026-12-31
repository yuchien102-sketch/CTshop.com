'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { API } from '@/lib/api';
export default function Login() {
  const [mode, setMode] = useState<'login'|'register'>('login');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [displayName, setDisplayName] = useState(''); const [referralCode, setReferralCode] = useState('');
  const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false); const router = useRouter();
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMessage('');
    try {
      const response = await fetch(`${API}/auth/${mode}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, displayName, referralCode }) });
      const data = await response.json(); if (!response.ok) throw new Error(data.message || '操作失敗');
      if (mode === 'register') { setMessage('註冊成功，請使用帳號登入。'); setMode('login'); setPassword(''); }
      else { localStorage.setItem('delta_access_token', data.accessToken); window.dispatchEvent(new Event('auth')); setMessage('登入成功'); router.push('/account'); }
    } catch (error) { setMessage(error instanceof Error ? error.message : '連線失敗，請確認 API 已啟動'); }
    finally { setBusy(false); }
  }
  return <main className="shell" style={{maxWidth:520,paddingTop:65,paddingBottom:90}}><div className="eyebrow">MEMBER ACCESS</div><h1 style={{fontSize:36}}>{mode === 'login' ? '會員登入' : '建立會員帳號'}</h1><form onSubmit={submit}><label className="muted">Email</label><input className="field" type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com"/><label className="muted">密碼</label><input className="field" type="password" required minLength={10} autoComplete={mode==='login'?'current-password':'new-password'} value={password} onChange={e=>setPassword(e.target.value)} placeholder="至少 10 個字元"/>{mode==='register' && <><label className="muted">顯示名稱</label><input className="field" required maxLength={40} value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="輸入商城顯示名稱"/><label className="muted">推薦碼（選填）</label><input className="field" maxLength={40} value={referralCode} onChange={e=>setReferralCode(e.target.value.toUpperCase())} placeholder="有推薦碼再填寫"/></>}<button className="btn primary" style={{width:'100%',marginTop:18}} disabled={busy}>{busy?'處理中…':mode==='login'?'登入':'註冊'}</button></form>{message && <p className="notice" style={{marginTop:16}}>{message}</p>}<button className="btn" style={{marginTop:16}} onClick={()=>{setMode(mode==='login'?'register':'login');setMessage('');}}>{mode==='login'?'還沒有帳號？建立會員':'已有帳號？返回登入'}</button><p className="muted" style={{fontSize:12,marginTop:20}}>目前尚未加入 Email 驗證及密碼重設流程。</p></main>
}
