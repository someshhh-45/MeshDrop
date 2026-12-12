import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {NativeStore} from './store';
import {mailbox,encrypt} from './private';

test('HPKE binds context and recipient, survives restart and retires old keys',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'meshdrop-keys-'));
 let store=new NativeStore(dir);
 try{
  const week=7*86400000;
  const first=await mailbox(store,0);
  const ciphertext=await encrypt(first.publicKey,'Private fixture','message-id');
  await assert.rejects(first.decrypt(ciphertext,'other-id'));
  const broken=Buffer.from(ciphertext,'base64');broken[broken.length-1]^=1;
  await assert.rejects(first.decrypt(broken.toString('base64'),'message-id'));
  store.close();store=new NativeStore(dir);
  const next=await mailbox(store,week);
  assert.notEqual(next.publicKey,first.publicKey);
  assert.equal(await next.decrypt(ciphertext,'message-id'),'Private fixture');
  const retired=await mailbox(store,week*2);
  await assert.rejects(retired.decrypt(ciphertext,'message-id'));
  await assert.rejects(encrypt('{}','message','id'));
 }finally{store.close();rmSync(dir,{recursive:true,force:true});}
});
