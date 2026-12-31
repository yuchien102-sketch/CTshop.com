'use client';
import {usePathname} from 'next/navigation';import {useState} from 'react';
let last=0;
export default function Template({children}:{children:React.ReactNode}){const path=usePathname();const [cls]=useState(()=>{const d=path.split('/').filter(Boolean).length+(path==='/cart'?1:path.startsWith('/account')?2:path.startsWith('/admin')?3:0);const c=d>=last?'page-in fwd':'page-in back';if(typeof window!=='undefined')last=d;return c});return <div className={cls} suppressHydrationWarning>{children}</div>}
