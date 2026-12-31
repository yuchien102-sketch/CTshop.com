import Catalog from '@/components/Catalog';
export const metadata={title:'商品｜CT SHOP'};
export default async function Products(){
  let products:any[]|null=null;
  try{const base=process.env.API_INTERNAL_URL||process.env.NEXT_PUBLIC_API_URL||'http://localhost:4000/api';const r=await fetch(`${base}/products`,{cache:'no-store'});if(r.ok)products=await r.json();}catch{}
  return <main className="shell shop"><h1>商品</h1>{products?<Catalog products={products}/>:<p className="notice" role="alert">商品暫時無法載入，請稍後重新整理。</p>}</main>;
}
