import {tile} from './tile';
// 有上傳圖片就顯示圖片，沒有才顯示單字色塊
export function art(p:{name:string;imageUrl?:string|null;category?:{name:string}|null}){
  const t=tile(p.name,p.category?.name);
  return p.imageUrl?{glyph:'',style:{background:`url("${p.imageUrl}") center/cover`}}:{glyph:t.glyph,style:t.style};
}
