// 商品色塊：依分類／名稱挑字與顏色，和新版試玩版一致
const KINDS:[RegExp,string,string][]=[[/AWM|子彈/i,'彈','#8a4660'],[/機器人|助手/,'機','#5b3f9c'],[/幣/,'幣','#2d6f86'],[/代肝|肝/,'肝','#3b4aa0']];
export function tile(name:string,category?:string){const hit=KINDS.find(k=>k[0].test(name))||KINDS.find(k=>k[0].test(category||''));
return {glyph:hit?hit[1]:Array.from(name)[0],style:{'--h':hit?hit[2]:'#39447c'} as React.CSSProperties}}
