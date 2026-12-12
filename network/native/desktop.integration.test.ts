// Controlled loopback test with synthetic fixes. NOT physical-device validation.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer,createConnection} from 'node:net';
import {generateKeyPairSync,randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
import {mailbox,encrypt} from './private';
import {NativeStore} from './store';
import {Frames,signed,verifyResponse,packet,decode,fingerprint,type Body} from './protocol';
async function freePort(){const s=createServer();await new Promise<void>(r=>s.listen(0,'127.0.0.1',r));const address=s.address();assert.ok(address&&typeof address!=='string');await new Promise<void>(r=>s.close(()=>r()));return address.port;}
test('native desktop persistence, geographic rejection and signed closure over TCP',{timeout:30000},async()=>{
 const data=mkdtempSync(join(tmpdir(),'meshdrop-desktop-'));const tcp=await freePort(),bridge=await freePort();
 const launch=()=>spawn(process.execPath,['--import','tsx','network/native/desktop.ts'],{env:{...process.env,MESH_NATIVE_DATA:data,MESH_NATIVE_PORT:String(tcp),MESH_NATIVE_BRIDGE:String(bridge)},stdio:['ignore','pipe','pipe']});
 let child=launch();
 const stop=async()=>{if(child.exitCode!==null||child.signalCode!==null)return;await new Promise<void>(resolve=>{child.once('exit',()=>resolve());child.kill('SIGTERM');});};
 let output='';
 const ready=async()=>{
 output='';child.stdout.on('data',d=>output+=d);child.stderr.on('data',d=>output+=d);

  await new Promise<void>((resolve,reject)=>{const limit=setTimeout(()=>reject(Error(output)),10000);child.stdout.on('data',()=>{if(output.includes('service ready')){clearTimeout(limit);resolve();}});child.on('exit',code=>{clearTimeout(limit);reject(Error('Startup '+code+output));});});
 };
 let ws:WebSocket|undefined;
 let desk:WebSocket|undefined;
 try{
  await ready();
  ws=new WebSocket(`ws://127.0.0.1:${bridge}`,{origin:'http://localhost:5173'});
  let state:{conversations:{text:string;direction:string;id:string;state:string}[];messages:Body[];requests:{id:string}[]}|undefined;
  ws.on('message',raw=>{const v=JSON.parse(raw.toString());if(v.type==='native-state')state=v;});
  await new Promise<void>((r,j)=>{ws!.once('open',r);ws!.once('error',j);});
  ws.send(JSON.stringify({type:'location',fix:{latitude:12.9716,longitude:77.5946,accuracy:5,timestamp:Date.now()}}));
  ws.send(JSON.stringify({type:'request',category:'Other',text:'Synthetic integration fixture only'}));
  const waitFor=async(check:()=>boolean)=>{const start=Date.now();while(!check()){if(Date.now()-start>10000)throw Error('Timed out '+output);await new Promise(r=>setTimeout(r,50));}};
  await waitFor(()=>!!state?.messages.some(m=>m.kind==='request'));
  const request=state!.messages.find(m=>m.kind==='request')!;
  const keys=generateKeyPairSync('ec',{namedCurve:'prime256v1'});const pub=keys.publicKey.export({type:'spki',format:'der'}).toString('base64');const origin=fingerprint(pub);
  async function exchange(body:Body,wrongProof=false){const socket=createConnection({host:'127.0.0.1',port:tcp});socket.setTimeout(3000,()=>socket.destroy());const frames=new Frames(socket);try{const nonce=randomUUID();frames.write({nonce});
    const challenge=verifyResponse(await frames.read(),nonce,'challenge');
    assert.equal('position' in challenge.data,false);
    frames.write(signed({type:'authenticate',nonce:wrongProof?randomUUID():challenge.data.proof,server:challenge.peer,time:Date.now()},keys.privateKey,pub));
    if(wrongProof){await assert.rejects(frames.read());return false;}
    const report=verifyResponse(await frames.read(),nonce,'location');frames.write(signed({type:'send',nonce:report.data.challenge,time:Date.now(),packet:packet(body,keys.privateKey,pub)},keys.privateKey,pub));const response=verifyResponse(await frames.read(),nonce,'ack');return response.data.accepted;}finally{socket.destroy();}}
  const helperStore=new NativeStore(join(data,'helper'));
  const helper=await mailbox(helperStore);
  helperStore.close();
  const offer={...request,encryptionKey:helper.publicKey,id:randomUUID(),origin,kind:'offer' as const,text:'Test offer'};
  assert.equal(await exchange(offer,true),false);
  assert.equal(await exchange(offer),true);
  const id=randomUUID();
  const cipher=await encrypt(request.encryptionKey!,'Private reply','meshdrop-private-v1:'+id+':'+origin+':'+request.origin);
  assert.equal(await exchange({...offer,id,kind:'chat',recipient:request.origin,text:cipher}),true);
  await waitFor(()=>!!state?.conversations.some(c=>c.text==='Private reply'&&c.direction==='received'));
  ws.send(JSON.stringify({type:'private',id:offer.id,text:'Received privately'}));
  await waitFor(()=>!!state?.conversations.some(c=>c.direction==='sent'));
  const sent=state!.conversations.find(c=>c.direction==='sent')!;
  assert.equal(await exchange({...offer,id:randomUUID(),kind:'receipt',recipient:request.origin,text:sent.id}),true);
  await waitFor(()=>!!state?.conversations.some(c=>c.state==='Recipient confirmed decryption'));
  assert.ok(!state!.messages.some(m=>m.kind==='chat'||m.kind==='receipt'));
  desk=new WebSocket(`ws://127.0.0.1:${bridge}/desk`,{origin:'http://localhost:5173'});
  const readDesk=()=>new Promise<string>((resolve,reject)=>{
   desk!.once('message',raw=>resolve(raw.toString()));
   desk!.once('error',reject);
  });
  assert.deepEqual(JSON.parse(await readDesk()),{type:'locked'});
  desk.send(JSON.stringify({type:'unlock',code:'00000000'}));
  assert.equal(JSON.parse(await readDesk()).type,'error');
  desk.send(JSON.stringify({type:'unlock',code:/desk code (\d+)/.exec(output)?.[1]}));
  const visible=await readDesk();
  assert.doesNotMatch(visible,/Private reply|Received privately|encryptionKey|conversations|enrollmentKey/);
  assert.equal(JSON.parse(visible).cases[0].offers[0].peer,origin);
  desk.send(JSON.stringify({type:'close',id:request.root,outcome:'cancelled'}));
  assert.equal(JSON.parse(await readDesk()).type,'error');
  desk.close();
  assert.equal(await exchange({...offer,id:randomUUID(),position:[0,0,5,request.created]}),false);
  ws.send(JSON.stringify({type:'close',id:request.root,outcome:'cancelled'}));
  await waitFor(()=>!!state?.messages.some(m=>m.kind==='cancelled'));
  assert.equal(await exchange({...offer,id:randomUUID()}),false);
  assert.ok(decode(packet(offer,keys.privateKey,pub)));
  ws.close();
  await stop();
  child=launch();
  await ready();
  ws=new WebSocket(`ws://127.0.0.1:${bridge}`,{origin:'http://localhost:5173'});
  const restored=await new Promise<{self:string;location:boolean;requests:{id:string;state:string}[]}>((resolve,reject)=>{
   ws!.once('message',raw=>resolve(JSON.parse(raw.toString())));
   ws!.once('error',reject);
  });
  assert.equal(restored.self,request.requester);
  assert.equal(restored.location,false);
  assert.equal(restored.requests.find(r=>r.id===request.root)?.state,'cancelled');
  ws.send(JSON.stringify({type:'location',fix:{latitude:12.9716,longitude:77.5946,accuracy:5,timestamp:Date.now()}}));
  await new Promise<void>(resolve=>ws!.once('message',()=>resolve()));
  assert.equal(await exchange({...offer,id:randomUUID()}),false);
 }finally{desk?.terminate();ws?.close();await stop();rmSync(data,{recursive:true,force:true});}
});

test('outbound request reports missing peer GPS then retries and gets signed storage ACK',{timeout:35000},async()=>{
 const data=mkdtempSync(join(tmpdir(),'meshdrop-outbound-'));
 const keys=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const pub=keys.publicKey.export({type:'spki',format:'der'}).toString('base64');
 let attempts=0,stored=false;
 const peer=createServer(socket=>{
  const frames=new Frames(socket);
  socket.setTimeout(4000,()=>socket.destroy());
  void (async()=>{
   const {nonce}=await frames.read() as {nonce:string};
   const proof=randomUUID(),challenge=randomUUID();
   frames.write(signed({type:'challenge',nonce,proof,time:Date.now()},keys.privateKey,pub));
   const auth=verifyResponse(await frames.read(),proof,'authenticate');
   const ready=++attempts>1;
   frames.write(signed({type:'location',nonce,challenge,time:Date.now(),position:ready?[12.9716,77.5946,5,Date.now()]:undefined},keys.privateKey,pub));
   if(!ready)return;
   const submission=verifyResponse(await frames.read(),challenge,'send');
   const packet=decode(submission.data.packet);
   if(!packet||submission.peer!==auth.peer||packet.body.text!=='Outbound test')return;
   stored=true;
   frames.write(signed({type:'ack',nonce,time:Date.now(),id:packet.body.id,accepted:true},keys.privateKey,pub));
   socket.end();
  })().catch(()=>socket.destroy());
 });
 await new Promise<void>(resolve=>peer.listen(0,'127.0.0.1',resolve));
 const address=peer.address();assert.ok(address&&typeof address!=='string');
 const tcp=await freePort(),bridge=await freePort();
 // Substitute discovery only inside this subprocess. Real framed TCP and signatures.
 const script=`import {Discovery} from './network/native/discovery.ts';
 Discovery.prototype.endpoints=()=>[{host:'127.0.0.1',port:${address.port}}];
 await import('./network/native/desktop.ts');`;
 const child=spawn(process.execPath,['--import','tsx','--input-type=module','-e',script],{env:{...process.env,MESH_NATIVE_DATA:data,MESH_NATIVE_PORT:String(tcp),MESH_NATIVE_BRIDGE:String(bridge)}});
 let ws:WebSocket|undefined;
 try{
  await new Promise<void>((resolve,reject)=>{
   child.stdout.on('data',chunk=>{if(String(chunk).includes('service ready'))resolve();});
   child.once('exit',()=>reject(Error('Service stopped')));
  });
  ws=new WebSocket('ws://127.0.0.1:'+bridge,{origin:'http://localhost:5173'});
  let missing=false;
  await new Promise<void>((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Outbound handshake timeout')),24000);
   ws!.on('open',()=>{
    ws!.send(JSON.stringify({type:'location',fix:{latitude:12.9716,longitude:77.5946,accuracy:5,timestamp:Date.now()}}));
    ws!.send(JSON.stringify({type:'request',category:'Other',text:'Outbound test'}));
   });
   ws!.on('message',raw=>{
    const diagnostic=JSON.parse(raw.toString()).requests?.[0]?.diagnostic;
    if(diagnostic?.includes('no fresh accurate location'))missing=true;
    if(diagnostic==='Peer acknowledged storage'){clearTimeout(timer);resolve();}
   });
   ws!.once('error',reject);
  });
  assert.ok(missing&&stored);
 }finally{
  ws?.terminate();child.kill();peer.close();
  if(child.exitCode===null&&child.signalCode===null)await new Promise<void>(r=>child.once('exit',()=>r()));
  rmSync(data,{recursive:true,force:true});
 }
});
