export const emit=(name:string,detail?:string)=>window.dispatchEvent(new CustomEvent(name,{detail}));
export function readCart():Record<string,number>{try{return JSON.parse(localStorage.getItem('delta_cart')||'{}')||{}}catch{return {}}}
export function writeCart(c:Record<string,number>){localStorage.setItem('delta_cart',JSON.stringify(c));emit('cart')}
