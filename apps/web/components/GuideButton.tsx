'use client';
export default function GuideButton(){return <button type="button" className="btn" onClick={()=>window.dispatchEvent(new Event('ct-guide'))}>新手教學</button>}
