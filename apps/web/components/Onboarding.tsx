'use client';
import {useEffect,useState} from 'react';
import shot1 from './tsukiri-shot1.webp';
import shot2 from './tsukiri-shot2.webp';
import shot3 from './tsukiri-shot3.webp';
import shot4 from './tsukiri-shot4.webp';

const KEY='ct-guide-seen';
const STEPS=[
  ['','歡迎來到 CT SHOP','三角洲行動專屬商城。花 20 秒看一下怎麼買。'],
  ['🛒','挑商品、下單','加入購物車後送出訂單，請在訂單顯示的期限內付款。'],
  ['🧾','付款並附上圖片','選轉帳或無卡存款，上傳付款截圖後按「已付款」。也可以用站內餘額折抵。'],
  ['🎮','等我們處理','代肝、AWM 請填遊戲資料；帳號發出後到會員中心查看。有問題按「售後客服單」。'],
];

// 同一張立繪的不同鏡位：[寬度, x, y]
const SHOT = [shot1, shot2, shot3, shot4];

/** 第一次進站的引導；之後可用首頁的「新手教學」重看 */
export default function Onboarding(){
  const [step,setStep]=useState(-1);
  useEffect(()=>{
    const open=()=>setStep(0);
    window.addEventListener('ct-guide',open);
    try{if(!localStorage.getItem(KEY))open();}catch{open();}
    return()=>window.removeEventListener('ct-guide',open);
  },[]);
  if(step<0)return null;
  const [,title,text]=STEPS[step],last=step===STEPS.length-1;
  const close=()=>{try{localStorage.setItem(KEY,'1');}catch{}setStep(-1);};
  return <div id="ob" role="dialog" aria-modal="true" aria-label="新手引導"><div className="w">
    <button className="obskip" onClick={close}>略過</button>
    <div className="art"><div className="shot" role="img" aria-label="吉祥物月璃" style={{backgroundImage:`url(${SHOT[step].src})`}}/></div>
    <h2>{title}</h2><p>{text}</p>
    <div className="dots">{STEPS.map((_,i)=><i key={i} className={i===step?'on':''}/>)}</div>
    <button className="btn primary go" onClick={last?close:()=>setStep(step+1)}>{last?'開始逛商城':'下一步'}</button>
  </div></div>;
}
