'use client';
import Link from 'next/link';import {useMe} from '@/lib/useMe';
export default function AdminLink(){const me=useMe();return me&&me.role!=='MEMBER'?<Link href="/admin">管理後台</Link>:null}
