import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {createServer,createConnection} from 'node:net';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {packet,decode,fingerprint,signed,verifyResponse,Frames,type Body} from './protocol';
import {NativeStore} from './store';
const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const pub=pair.publicKey.export({type:'spki',format:'der'}).toString('base64');
function body():Body{const now=Date.now(),id=fingerprint(pub);return {version:1,id:randomUUID(),root:randomUUID(),origin:id,requester:id,kind:'request',text:'Need supplies',category:'Supplies',created:now,expires:now+60000,position:[12,77,5,now],stage:0,dataset:'a'.repeat(64),region:'fixture-only',strictRegion:false};}
test('native signature binds message and geographic scope',()=>{
 const wire=packet(body(),pair.privateKey,pub);assert.ok(decode(wire));
 const changed=JSON.parse(wire.body);changed.stage=3;assert.equal(decode({...wire,body:JSON.stringify(changed)}),undefined);
 assert.equal(decode({...wire,hop:9}),undefined);
 assert.equal(decode(wire,Date.now()+70000),undefined);
});
test('challenge rejects replay, false identity and wrong operation',()=>{
 const nonce=randomUUID(),response=signed({type:'location',nonce,time:Date.now()},pair.privateKey,pub);
 assert.equal(verifyResponse(response,nonce,'location').peer,fingerprint(pub));
 assert.throws(()=>verifyResponse(response,randomUUID(),'location'));
 assert.throws(()=>verifyResponse(response,nonce,'ack'));
 assert.throws(()=>verifyResponse({...response,signature:'AA=='},nonce,'location'));
});
test('native framed exchange survives a real TCP socket',async()=>{
 const server=createServer(socket=>{const f=new Frames(socket);void f.read().then(v=>{f.write(v);socket.end();});});
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 const address=server.address();assert.ok(address&&typeof address!=='string');
 const client=createConnection({host:'127.0.0.1',port:address.port});
 try{const frames=new Frames(client);frames.write({nonce:'loopback fixture'});assert.deepEqual(await frames.read(),{nonce:'loopback fixture'});}finally{client.destroy();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});
test('encrypted SQLite payload survives restart and transaction rollback',()=>{
 const dir=mkdtempSync(join(tmpdir(),'meshdrop-native-'));
 try{
  let store=new NativeStore(dir);store.put('request:1','request',{secret:'private-location-fixture'});
  assert.throws(()=>store.transaction(()=>{store.put('request:2','request',{secret:'rollback'});throw Error('interrupt');}));
  assert.equal(store.get('request:2'),undefined);store.close();
  assert.equal(readFileSync(join(dir,'native.db')).includes(Buffer.from('private-location-fixture')),false);
  store=new NativeStore(dir);assert.deepEqual(store.get('request:1'),{secret:'private-location-fixture'});store.close();
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('reject signed malformed scopes and noncanonical key encodings',()=>{
 for(const change of [{strictRegion:'false'},{created:Date.now()+0.5},{policy:42},{root:[randomUUID()]}]){
  assert.equal(decode(packet({...body(),...change} as Body,pair.privateKey,pub)),undefined);
 }
 const alias=Buffer.concat([Buffer.from(pub,'base64'),Buffer.from([0])]).toString('base64');
 const id=fingerprint(alias);
 assert.equal(decode(packet({...body(),origin:id,requester:id},pair.privateKey,alias)),undefined);
});
