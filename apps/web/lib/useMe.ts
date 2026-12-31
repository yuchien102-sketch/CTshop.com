'use client';
import {useEffect,useState} from 'react';import {usePathname} from 'next/navigation';
import {apiRequest,getToken} from './api';import type {Me} from './access';
export function useMe(){const path=usePathname();const [me,setMe]=useState<Me|null>(null);
useEffect(()=>{let live=true;const load=()=>{if(!getToken()){setMe(null);return}apiRequest('/me').then(r=>{if(live)setMe({role:r.user.role,permissions:r.permissions||[]})}).catch(()=>{if(live)setMe(null)})};load();window.addEventListener('auth',load);return()=>{live=false;window.removeEventListener('auth',load)}},[path]);
return me}
