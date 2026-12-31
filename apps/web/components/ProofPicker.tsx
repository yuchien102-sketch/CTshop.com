'use client';
/** 選圖片並壓縮成 JPEG（避免超過伺服器上限） */
export default function ProofPicker({value,onChange}:{value:string;onChange:(v:string)=>void}){
  function pick(file?:File){
    onChange('');
    if(!file)return;
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      let size=1600,out='';
      do{
        const k=Math.min(1,size/Math.max(img.width,img.height)),c=document.createElement('canvas');
        c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
        const x=c.getContext('2d')!;x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);
        out=c.toDataURL('image/jpeg',0.75);size*=0.75;
      }while(out.length>700000);
      URL.revokeObjectURL(url);onChange(out);
    };
    img.onerror=()=>{URL.revokeObjectURL(url);window.alert('這個檔案不是可讀取的圖片');};
    img.src=url;
  }
  return <div><label className="muted">付款截圖／收據照片（必附）</label><input className="field" type="file" accept="image/*" onChange={e=>pick(e.target.files?.[0])}/>{value&&<img src={value} alt="憑證預覽" style={{maxWidth:'100%',maxHeight:200}}/>}</div>;
}
