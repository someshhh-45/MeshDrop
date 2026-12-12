import {Aes256Gcm,CipherSuite,DhkemX25519HkdfSha256,HkdfSha256} from '@hpke/core';
import {randomBytes,randomInt} from 'node:crypto';
import type {NativeStore} from './store';

// Tink HpkePublicKey v0 with X25519, HKDF-SHA256, AES-256-GCM and a 32-byte public key.
// Only the pinned template is accepted. Cryptographic operations use the HPKE library.
const template=Buffer.from('12060801100118021a20','hex');
const typeUrl='type.googleapis.com/google.crypto.tink.HpkePublicKey';
const suite=new CipherSuite({kem:new DhkemX25519HkdfSha256(),kdf:new HkdfSha256(),aead:new Aes256Gcm()});
type Secret={id:number;seed:string;created:number};
const prefix=(id:number)=>{const p=Buffer.alloc(5);p[0]=1;p.writeUInt32BE(id,1);return p;};
const pair=(s:Secret)=>suite.kem.deriveKeyPair(Buffer.from(s.seed,'base64'));
export async function mailbox(store:NativeStore,now=Date.now()){
 const keys=store.get<Secret[]>('private-keys')??[];
 if(!keys.length||now-keys[0].created>=7*86400000){
  keys.unshift({id:randomInt(1,2147483647),seed:randomBytes(32).toString('base64'),created:now});
  keys.splice(2);
  store.put('private-keys','secret',keys);
 }
 const current=keys[0];
 const raw=Buffer.from(await suite.kem.serializePublicKey((await pair(current)).publicKey));
 const publicKey=JSON.stringify({primaryKeyId:current.id,key:[{keyData:{typeUrl,value:Buffer.concat([template,raw]).toString('base64'),keyMaterialType:'ASYMMETRIC_PUBLIC'},status:'ENABLED',keyId:current.id,outputPrefixType:'TINK'}]});
 async function decrypt(text:string,context:string){
  const wire=Buffer.from(text,'base64');
  const key=keys.find(s=>prefix(s.id).equals(wire.subarray(0,5)));
  if(!key||wire.length<54)throw Error('Invalid recipient');
  const plaintext=await suite.open({recipientKey:await pair(key),enc:wire.subarray(5,37),info:Buffer.from(context)},wire.subarray(37));
  const message=new TextDecoder('utf-8',{fatal:true}).decode(plaintext);
  if(!message.trim()||message.length>1000)throw Error('Invalid message');
  return message;
 }
 return {publicKey,decrypt};
}
export async function encrypt(keyset:string,text:string,context:string){
 if(!text.trim()||text.length>1000||keyset.length>4096)throw Error('Invalid message or key');
 const value=JSON.parse(keyset);
 const entry=value.key.find((item:{keyId:number})=>item.keyId===value.primaryKeyId);
 if(!entry||!Number.isInteger(entry.keyId)||entry.keyId<=0||entry.keyId>2147483647||entry.status!=='ENABLED'||entry.outputPrefixType!=='TINK'||entry.keyData.typeUrl!==typeUrl||entry.keyData.keyMaterialType!=='ASYMMETRIC_PUBLIC')throw Error('Unsupported contact key');
 const data=Buffer.from(entry.keyData.value,'base64');
 if(data.length!==template.length+32||!template.equals(data.subarray(0,template.length)))throw Error('Unexpected HPKE parameters');
 const recipientPublicKey=await suite.kem.deserializePublicKey(data.subarray(template.length));
 const {enc,ct}=await suite.seal({recipientPublicKey,info:Buffer.from(context)},Buffer.from(text));
 return Buffer.concat([prefix(entry.keyId),Buffer.from(enc),Buffer.from(ct)]).toString('base64');
}
