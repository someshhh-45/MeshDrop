import {createHash,createPublicKey,sign,verify,type KeyObject} from 'node:crypto';
import type {Socket} from 'node:net';
import {validFix,type Fix} from '../geography';
export const radii=[500,1000,2000,4000];
export type Body={version:1;id:string;root:string;origin:string;requester:string;kind:'request'|'offer'|'accepted'|'cancelled'|'resolved'|'chat'|'receipt';text:string;category:string;created:number;expires:number;position:[number,number,number,number];stage:number;dataset:string;region:string;strictRegion:boolean;policy?:string;recipient?:string;credential?:unknown;acceptedOffer?:string;encryptionKey?:string};
export type Packet={body:string;key:string;signature:string;hop:number};
export const fingerprint=(key:string)=>createHash('sha256').update(Buffer.from(key,'base64')).digest('hex');
export function verifySignature(key:string,signature:string,data:string){
 try{
  if(key.length>256||signature.length>256)return false;
  const der=Buffer.from(key,'base64');
  const publicKey=createPublicKey({key:der,format:'der',type:'spki'});
  return publicKey.asymmetricKeyDetails?.namedCurve==='prime256v1'&&
   publicKey.export({format:'der',type:'spki'}).equals(der)&&
   verify('sha256',Buffer.from(data),publicKey,Buffer.from(signature,'base64'));
 }catch{return false;}
}
export function signed(data:object,key:KeyObject,publicKey:string){const text=JSON.stringify(data);return {data:text,key:publicKey,signature:sign('sha256',Buffer.from(text),key).toString('base64')};}
export function packet(body:Body,key:KeyObject,publicKey:string):Packet {const s=signed(body,key,publicKey);return {body:s.data,key:s.key,signature:s.signature,hop:0};}
export const position=(p:Body):Fix=>({latitude:p.position[0],longitude:p.position[1],accuracy:p.position[2],timestamp:p.position[3]});
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hash=/^[a-f0-9]{64}$/;
export function decode(value:unknown,now=Date.now()):{wire:Packet;body:Body}|undefined {
 try{
  if(!value||typeof value!=='object')return;
  const p=value as Packet;
  if(typeof p.body!=='string'||p.body.length>14000||typeof p.key!=='string'||typeof p.signature!=='string'||!Number.isInteger(p.hop)||p.hop<0||p.hop>8)return;
  const b:Body=JSON.parse(p.body);
  if(!b||typeof b.strictRegion!=='boolean'||!Number.isSafeInteger(b.created)||!Number.isSafeInteger(b.expires))return;
  if([b.id,b.root,b.origin,b.requester,b.dataset].some(v=>typeof v!=='string'))return;
  if(b.acceptedOffer!==undefined&&(typeof b.acceptedOffer!=="string"||!uuid.test(b.acceptedOffer)))return;
  if(b.policy!==undefined&&(typeof b.policy!=='string'||!hash.test(b.policy)))return;
  if(b.version!==1||!uuid.test(b.id)||!uuid.test(b.root)||!hash.test(b.origin)||!hash.test(b.requester)||fingerprint(p.key)!==b.origin)return;
  if(!['request','offer','accepted','cancelled','resolved','chat','receipt'].includes(b.kind)||!['offer','chat','receipt'].includes(b.kind)&&b.origin!==b.requester)return;
  if(!Number.isFinite(b.created)||!Number.isFinite(b.expires)||b.created>now+5000||b.expires<=now||b.expires<=b.created||b.expires-b.created>1800000)return;
  if(!Array.isArray(b.position)||b.position.length!==4||!validFix(position(b),b.created)||!Number.isInteger(b.stage)||b.stage<0||b.stage>=radii.length)return;
  if(typeof b.text!=='string'||!b.text||b.text.length>4096||!['Medical','Rescue','Supplies','Other'].includes(b.category)||!hash.test(b.dataset)||typeof b.region!=='string'||!b.region||b.region.length>128)return;
  if(['chat','receipt'].includes(b.kind)&&!hash.test(b.recipient??''))return;
  if(b.encryptionKey!==undefined&&(typeof b.encryptionKey!=='string'||b.encryptionKey.length>4096))return;
  if(!verifySignature(p.key,p.signature,p.body))return;
  return {wire:p,body:b};
 }catch{return;}
}
export function verifyResponse(value:unknown,nonce:string,type:string):{peer:string;data:Record<string,unknown>} {
 if(!value||typeof value!=='object')throw Error('Invalid response');
 const v=value as {data:string;key:string;signature:string};
 if(typeof v.data!=='string'||typeof v.key!=='string'||typeof v.signature!=='string'||!verifySignature(v.key,v.signature,v.data))throw Error('Invalid signature');
 const d=JSON.parse(v.data) as Record<string,unknown>;
 if(d.nonce!==nonce||d.type!==type||typeof d.time!=='number'||Math.abs(Date.now()-d.time)>10000)throw Error('Stale response');
 return {peer:fingerprint(v.key),data:d};
}
export class Frames {
 private buffer=Buffer.alloc(0);
 private pending:{resolve:(v:unknown)=>void;reject:(e:Error)=>void}|undefined;
 private error:Error|undefined;
 constructor(private socket:Socket){
  socket.on('data',data=>{this.buffer=Buffer.concat([this.buffer,data]);if(this.buffer.length>32768)this.fail(Error('Frame capacity'));else this.drain();});
  socket.on('error',e=>this.fail(e));socket.on('end',()=>this.fail(Error('Connection ended')));socket.on('close',()=>this.fail(Error('Connection closed')));
 }
 private fail(e:Error){this.error=e;this.pending?.reject(e);this.pending=undefined;this.socket.destroy();}
 private drain(){
  if(!this.pending||this.buffer.length<4)return;
  const size=this.buffer.readUInt32BE();if(size<1||size>16384){this.fail(Error('Invalid frame size'));return;}
  if(this.buffer.length<size+4)return;
  const value=this.buffer.subarray(4,size+4);this.buffer=this.buffer.subarray(size+4);
  const pending=this.pending;this.pending=undefined;
  try{pending.resolve(JSON.parse(value.toString('utf8')));}catch{pending.reject(Error('Invalid JSON'));}
 }
 read():Promise<unknown>{if(this.error)return Promise.reject(this.error);if(this.pending)return Promise.reject(Error('Concurrent frame reads'));return new Promise((resolve,reject)=>{this.pending={resolve,reject};this.drain();});}
 write(value:unknown){const data=Buffer.from(JSON.stringify(value));if(!data.length||data.length>16384)throw Error('Frame too large');const length=Buffer.alloc(4);length.writeUInt32BE(data.length);this.socket.write(Buffer.concat([length,data]));}
}
