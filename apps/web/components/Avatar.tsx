'use client';
import {useState} from 'react';
export default function Avatar({src,name,size=44}:{src?:string;name?:string;size?:number}){const [bad,setBad]=useState('');
const box={width:size,height:size,borderRadius:'50%',flex:'none',objectFit:'cover' as const,background:'var(--panel2)',display:'inline-flex',alignItems:'center',justifyContent:'center',fontWeight:700,verticalAlign:'middle',marginRight:8};
return src&&bad!==src?<img src={src} alt="" width={size} height={size} referrerPolicy="no-referrer" style={box} onError={()=>setBad(src)}/>:<span style={box} aria-hidden="true">{Array.from(name||'客')[0]}</span>}
