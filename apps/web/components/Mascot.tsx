'use client';
import {useState} from 'react';
import tsukiri from './tsukiri.webp';
const LINES=["……別看我。先看商品。"];
export default function Mascot(){const [i,setI]=useState(0);const talk=()=>setI(n=>(n+1)%LINES.length);
return <figure className="mascot"><img src={tsukiri.src} alt="吉祥物月璃" width={tsukiri.width} height={tsukiri.height} onClick={talk}/><button type="button" className="mascot-say" onClick={talk} aria-live="polite"><b>月璃</b>{LINES[i]}</button></figure>}
