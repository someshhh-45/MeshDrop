import {readFileSync,writeFileSync} from "node:fs";
import {randomBytes,createCipheriv,createDecipheriv} from "node:crypto";
import {basename,join} from "node:path";
import {writeAtomic} from "./storage";
export function encryptedStorage(directory:string){
 const path=join(directory,"storage.key");
 let key:Buffer;
 try{key=readFileSync(path);}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;try{writeFileSync(path,randomBytes(32),{flag:"wx",mode:0o600});}catch(err){if((err as NodeJS.ErrnoException).code!=="EEXIST")throw err;}key=readFileSync(path);}
 if(key.length!==32)throw Error("Invalid storage key");
 function write(file:string,value:unknown){
  const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);cipher.setAAD(Buffer.from("meshdrop-storage-v1:"+basename(file)));
  const data=Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
  writeAtomic(file,{version:1,iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),data:data.toString("base64")});
 }
 function read(file:string):unknown[]{
  let raw:unknown;
  try{raw=JSON.parse(readFileSync(file,"utf8"));}catch(e){if((e as NodeJS.ErrnoException).code==="ENOENT")return [];throw e;}
  if(Array.isArray(raw)){write(file,raw);return raw;}
  if(!raw||typeof raw!=="object")throw Error("Invalid encrypted storage");
  const v=raw as {version:number;iv:string;tag:string;data:string};
  if(v.version!==1||typeof v.iv!=="string"||typeof v.tag!=="string"||typeof v.data!=="string")throw Error("Invalid encrypted storage");
  const iv=Buffer.from(v.iv,"base64"),tag=Buffer.from(v.tag,"base64");if(iv.length!==12||tag.length!==16)throw Error("Invalid encrypted storage");
  const decipher=createDecipheriv("aes-256-gcm",key,iv);decipher.setAAD(Buffer.from("meshdrop-storage-v1:"+basename(file)));decipher.setAuthTag(tag);
  const value:unknown=JSON.parse(Buffer.concat([decipher.update(Buffer.from(v.data,"base64")),decipher.final()]).toString("utf8"));
  if(!Array.isArray(value))throw Error("Invalid stored array");return value;
 }
 return {read,write};
}
