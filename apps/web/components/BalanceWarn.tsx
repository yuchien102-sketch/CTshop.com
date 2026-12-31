'use client';
export const overLimit=(value:string|number,balance:number,due:number)=>{const n=Number(value)||0;return n<0||n>balance||n>due};
export default function BalanceWarn({value,balance,due}:{value:string|number;balance:number;due:number}){
  const n=Number(value)||0;
  if(!overLimit(n,balance,due))return null;
  const [title,text]=n>balance?['餘額不足',`目前可用 NT$ ${balance}，還差 NT$ ${n-balance}`]:n>due?['超過未付金額',`這張訂單只需要 NT$ ${due}`]:['金額不正確','請輸入 0 以上的數字'];
  return <div className="warnbox" role="alert"><div><b>{title}</b><small>{text}</small></div></div>;
}
