import {publicKeyFromProtobuf,publicKeyToProtobuf,generateKeyPair} from "@libp2p/crypto/keys";
import {base58} from "./signatures";
import {validFix,type Fix} from "./geography";
type Identity=Awaited<ReturnType<typeof generateKeyPair>>;
type Report={peer:string;nonce:string;issuedAt:number;fix:Fix|null;publicKey:string;signature:string};
const bytes=(r:Omit<Report,"signature"|"publicKey">)=>new TextEncoder().encode(JSON.stringify(["meshdrop-location-v2",r.peer,r.nonce,r.issuedAt,r.fix===null?null:[r.fix.latitude,r.fix.longitude,r.fix.accuracy,r.fix.timestamp]]));
export async function signLocation(identity:Identity,peer:string,nonce:string,fix:Fix|null):Promise<Report>{
  const data={peer,nonce,issuedAt:Date.now(),fix:fix?{latitude:fix.latitude,longitude:fix.longitude,accuracy:fix.accuracy,timestamp:fix.timestamp}:null};
  return {...data,publicKey:Buffer.from(publicKeyToProtobuf(identity.publicKey)).toString("base64"),signature:Buffer.from(await identity.sign(bytes(data))).toString("base64")};
}
export async function verifyLocation(value:unknown,peer:string,nonce:string,now=Date.now()):Promise<Fix|null|undefined>{
  try{
    if(!value||typeof value!=="object")return undefined;
    const r=value as Report;
    if(r.peer!==peer||r.nonce!==nonce||!Number.isFinite(r.issuedAt)||Math.abs(now-r.issuedAt)>10_000||typeof r.publicKey!=="string"||r.publicKey.length>128||typeof r.signature!=="string"||r.signature.length>128||r.fix!==null&&!validFix(r.fix,now))return undefined;
    const key=publicKeyFromProtobuf(Buffer.from(r.publicKey,"base64"));
    if(key.type!=="Ed25519")return undefined;
    const protobuf=publicKeyToProtobuf(key);
    if(base58(Uint8Array.from([0,protobuf.length,...protobuf]))!==peer)return undefined;
    return await key.verify(bytes(r),Buffer.from(r.signature,"base64"))?r.fix:undefined;
  }catch{return undefined;}
}
