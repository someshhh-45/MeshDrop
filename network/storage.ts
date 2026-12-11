import { readFileSync, writeFileSync, renameSync, openSync, fsyncSync, closeSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
export function readArray(path:string):unknown[]{
  try{const value:unknown=JSON.parse(readFileSync(path,"utf8"));if(!Array.isArray(value))throw Error("Expected JSON array: "+path);return value;}
  catch(error){if((error as NodeJS.ErrnoException).code==="ENOENT")return [];throw error;}
}
export function writeAtomic(path:string,value:unknown):void{
  const tmp=path+"."+randomUUID()+".tmp";
  try{
    writeFileSync(tmp,JSON.stringify(value),{mode:0o600,flag:"wx"});
    const fd=openSync(tmp,"r+");try{fsyncSync(fd);}finally{closeSync(fd);}
    renameSync(tmp,path);
  }finally{try{unlinkSync(tmp);}catch{/* Preserve the primary write error; a temporary file may require cleanup. */}}
}
