export const ticketName=(t:{title?:string|null;seq?:number})=>t.title||`工單-${String(t.seq??0).padStart(4,'0')}`;
