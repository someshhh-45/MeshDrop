import {verifySignature} from './protocol';
export type Authority={id:string;name:string;publicKey:string;roles:string[];revoked:string[];revocationsUpdated:number};
export function verifiedRole(roots:Authority[],credential:unknown,device:string,now=Date.now()){
 try{
  const {data,signature}=credential as {data:string;signature:string};
  if(typeof data!=='string'||data.length>8192||typeof signature!=='string')return;
  const claim=JSON.parse(data);
  const matches=roots.filter(r=>r.id===claim.issuer);
  if(matches.length!==1)return;
  const issuer=matches[0],week=7*86400000;
  if(!Number.isSafeInteger(issuer.revocationsUpdated)||issuer.revocationsUpdated>now||now-issuer.revocationsUpdated>week)return;
  if(!Array.isArray(issuer.roles)||!issuer.roles.includes(claim.role)||!Array.isArray(issuer.revoked)||issuer.revoked.includes(claim.serial))return;
  if(typeof claim.serial!=='string'||!claim.serial||claim.serial.length>128||claim.device!==device)return;
  if(!Number.isSafeInteger(claim.issued)||!Number.isSafeInteger(claim.expires)||claim.issued>now+5000||claim.expires<=now||claim.expires<=claim.issued||claim.expires-claim.issued>30*86400000)return;
  if(verifySignature(issuer.publicKey,signature,data))return issuer.name+' · '+claim.role;
 }catch{return;}
}
