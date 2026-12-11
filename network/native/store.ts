import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import type {Packet} from './protocol';
export class NativeStore {
 private db:DatabaseSync;
 private key:Buffer;
 constructor(directory:string){
  mkdirSync(directory,{recursive:true,mode:0o700});const path=join(directory,'database.key');
  try{this.key=readFileSync(path);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;this.key=randomBytes(32);writeFileSync(path,this.key,{flag:'wx',mode:0o600});}
  if(this.key.length!==32)throw Error('Invalid storage key');
  this.db=new DatabaseSync(join(directory,'native.db'));this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload BLOB NOT NULL);');
 }
 private encrypt(id:string,value:unknown){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',this.key,iv);cipher.setAAD(Buffer.from(id));const data=Buffer.concat([cipher.update(JSON.stringify(value)),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),data]);}
 private decrypt(id:string,raw:Uint8Array){const b=Buffer.from(raw),cipher=createDecipheriv('aes-256-gcm',this.key,b.subarray(0,12));cipher.setAAD(Buffer.from(id));cipher.setAuthTag(b.subarray(12,28));return JSON.parse(Buffer.concat([cipher.update(b.subarray(28)),cipher.final()]).toString());}
 put(id:string,kind:string,value:unknown){this.db.prepare('INSERT INTO records VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(id,kind,this.encrypt(id,value));}
 get<T>(id:string):T|undefined{const row=this.db.prepare('SELECT payload FROM records WHERE id=?').get(id);return row?this.decrypt(id,row.payload as Uint8Array) as T:undefined;}
 list<T>(kind:string):T[]{return this.db.prepare('SELECT id,payload FROM records WHERE kind=?').all(kind).map(r=>this.decrypt(r.id as string,r.payload as Uint8Array) as T);}
 remove(id:string){this.db.prepare('DELETE FROM records WHERE id=?').run(id);}
 transaction(action:()=>void){this.db.exec('BEGIN IMMEDIATE');try{action();this.db.exec('COMMIT');}catch(e){this.db.exec('ROLLBACK');throw e;}}
 close(){this.db.close();}
}
export type StoredPacket={wire:Packet;sent:string[];expires:number};
