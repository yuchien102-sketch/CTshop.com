import './globals.css';
import type { Metadata } from 'next';
import Link from 'next/link';
import avatar from '@/components/tsukiri-avatar.webp';
import AuthLink from '@/components/AuthLink';
import MemberNav from '@/components/MemberNav';
import AdminLink from '@/components/AdminLink';
import Onboarding from '@/components/Onboarding';
import BottomNav from '@/components/BottomNav';
import GameInfoPrompt from '@/components/GameInfoPrompt';
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' as const };
export const metadata: Metadata = { title: 'CT SHOP｜三角洲行動商城', description: '三角洲行動商品商城' };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="zh-Hant"><body><header className="shell topbar"><Link className="brand" href="/"><img className="brand-avatar" src={avatar.src} alt="" width={34} height={34}/>CT<span> </span>SHOP</Link><nav className="nav"><Link href="/">商城首頁</Link><Link href="/products">商品列表</Link><Link href="/reviews">會員評價</Link><Link href="/account">會員中心</Link><Link href="/raffles">抽獎</Link><MemberNav/><Link href="/cart">購物車</Link><AdminLink/></nav><AuthLink/></header>{children}<footer className="shell footer">CT SHOP · 三角洲行動商城</footer><GameInfoPrompt/><BottomNav/><Onboarding/></body></html> }
