import {randomInt} from 'node:crypto';
import {rescueCases} from './desk';
import {policyHash} from './policy';
import {createServer,createConnection,type Socket} from 'node:net';
import {generateKeyPairSync,createPrivateKey,createPublicKey,randomUUID,createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {WebSocketServer,WebSocket} from 'ws';
import {parseBoundaries,resolveRegion,validFix,distanceKm,type Fix} from '../geography';
import {cachedFix} from '../locationConfidence';
import {createRateLimiter} from '../rateLimiter';
import {Frames,decode,packet,position,radii,signed,verifyResponse,fingerprint,type Body,type Packet} from './protocol';
import {NativeStore,type StoredPacket} from './store';
import {verifiedRole,type Authority} from './credentials';
import {mailbox,encrypt} from './private';
import {Discovery,type Endpoint} from './discovery';
const directory=process.env.MESH_NATIVE_DATA??'.meshdrop/native';
const tcpPort=Number(process.env.MESH_NATIVE_PORT??42420),bridgePort=Number(process.env.MESH_NATIVE_BRIDGE??8787);
if(![tcpPort,bridgePort].every(p=>Number.isInteger(p)&&p>=1024&&p<=65535))throw Error('Invalid listen port');const db=new NativeStore(directory);
let inbox=await mailbox(db);
type Conversation={id:string;peer:string;at:number;direction:'sent'|'received';text:string;state:string};
const history=()=>db.list<Conversation>('conversation').sort((a,b)=>a.at-b.at);
const context=(id:string,from:string,to:string)=>['meshdrop-private-v1',id,from,to].join(':');
const privateContacts=()=>rows().map(r=>decode(r.wire)?.body).filter((b):b is Body=>!!b&&!!b.encryptionKey&&b.origin!==self&&['request','offer','chat'].includes(b.kind)&&(!b.recipient||b.recipient===self)).sort((a,b)=>b.stage-a.stage);
const privatePath=directory+'/identity.pem';
let pem:Buffer;
try{pem=readFileSync(privatePath);}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')throw e;const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});pem=Buffer.from(pair.privateKey.export({format:'pem',type:'pkcs8'}));writeFileSync(privatePath,pem,{flag:'wx',mode:0o600});}
const key=createPrivateKey(pem),publicKey=createPublicKey(key).export({format:'der',type:'spki'}).toString('base64'),self=fingerprint(publicKey);
const authorities:Authority[]=JSON.parse(readFileSync('android/app/src/main/assets/trusted-authorities.json','utf8'));
const ownCredential=()=>db.get<unknown>('responder');
const role=(b:Body)=>b.kind==='offer'?verifiedRole(authorities,b.credential,b.origin):undefined;
const policyBytes=readFileSync('android/app/src/main/assets/routing-policy.json');
const routing=JSON.parse(policyBytes.toString()) as {version:number;categories:Record<string,number[]>;expansionMs:number;urgentExpansionMs:number;lifetimeMs:number;maxHops:number;replication:number;strictRegion:boolean;boundaryLevel:string};
if(!['ADM0','ADM1','ADM2'].includes(routing.boundaryLevel))throw Error('Unsupported boundary level');
const stem=routing.boundaryLevel==='ADM1'?'boundaries':'boundaries-'+routing.boundaryLevel;
const raw=gunzipSync(readFileSync(`android/app/src/main/assets/${stem}.geojson.gz`));
const meta=JSON.parse(readFileSync(`android/app/src/main/assets/${stem}.metadata.json`,'utf8')) as {sha256:string};
const dataset=createHash('sha256').update(raw).digest('hex');if(dataset!==meta.sha256)throw Error('Boundary integrity failure');
const geography=JSON.parse(raw.toString('utf8'));
const boundaries=parseBoundaries(geography);
const regions=new Map<string,string>();
for(const feature of geography.features)regions.set(feature.properties.shapeID,feature.properties.shapeName);
const policyDigest=policyHash(policyBytes);
if(routing.version!==1||!Number.isSafeInteger(routing.urgentExpansionMs)||routing.urgentExpansionMs<10000||routing.expansionMs<10000||routing.lifetimeMs<60000||routing.lifetimeMs>1800000||routing.maxHops<1||routing.maxHops>8||routing.replication<1||routing.replication>32)throw Error('Invalid routing policy');
for(const category of ['Medical','Rescue','Supplies','Other']){const r=routing.categories[category];if(!Array.isArray(r)||r.length!==radii.length||r.some((v,i)=>!Number.isFinite(v)||v<=0||v>50000||i>0&&v<=r[i-1]))throw Error('Invalid category radii');}
const locations=new Map<WebSocket,Fix>();
const here=()=>[...locations.values()].sort((a,b)=>b.timestamp-a.timestamp).map(f=>cachedFix(f)).find(Boolean);
const limiter=createRateLimiter();
const links=new Map<string,{endpoint:Endpoint;at:number}>();
const events:{at:number;kind:string;id?:string;peer?:string}[]=[];
const sockets=new Set<Socket>();
const closure=(b:Body)=>!!(b.requester===self&&db.get<Request>('request:'+b.root)?.closure)||(db.get<{expires:number}>('closed:'+b.requester+':'+b.root)?.expires??0)>Date.now();
const eligible=(b:Body,fix:Fix|undefined)=>(!['request','offer'].includes(b.kind)||!closure(b))&&!!fix&&validFix(fix)&&b.dataset===dataset&&b.policy===policyDigest&&resolveRegion(position(b),boundaries)===b.region&&(!(routing.strictRegion||b.strictRegion)||resolveRegion(fix,boundaries)===b.region)&&distanceKm(position(b),fix)*1000+fix.accuracy+b.position[2]<=routing.categories[b.category][b.stage];
type Request={acceptedOffer?:string;id:string;text:string;category:string;created:number;expires:number;stage:number;state:string;body?:Body;closure?:Body['kind']};
function record(kind:string,id?:string,peer?:string){events.unshift({at:Date.now(),kind,id,peer});if(events.length>200)events.pop();}
function rows(){return db.list<StoredPacket>('packet').filter(r=>r.expires>Date.now());}
function accept(wire:Packet,nested=false){
 const decoded=decode(wire);if(!decoded||!eligible(decoded.body,here())){record('Geographic or signature rejection');return false;}
 const b=decoded.body;const old=db.get<StoredPacket>('packet:'+b.id);if(old)return old.wire.signature===wire.signature;
 if(['request','offer'].includes(b.kind)&&closure(b))return false;
 if(!limiter.allow('origin:'+b.origin,30,30)||rows().length>=(b.kind==='request'?480:500))return false;
 const save=()=>{db.put('packet:'+b.id,'packet',{wire,sent:[],expires:b.expires});if(['accepted','cancelled','resolved'].includes(b.kind))db.put('closed:'+b.requester+':'+b.root,'closed',{id:'closed:'+b.requester+':'+b.root,expires:b.expires});};
 if(nested)save();else db.transaction(save);
 record('Stored '+b.kind,b.id,b.origin);return true;
}
async function receive(wire:Packet,b:Body){
 if(b.recipient!==self||!['chat','receipt'].includes(b.kind))return accept(wire);
 if(!eligible(b,here()))return false;
 const existing=db.get<StoredPacket>('packet:'+b.id);
 if(existing)return existing.wire.signature===wire.signature;
 if(b.kind==='receipt'){
  const sent=db.get<Conversation>('conversation:'+b.text);
  if(!sent||sent.direction!=='sent'||sent.peer!==b.origin||!accept(wire))return false;
  db.put('conversation:'+sent.id,'conversation',{...sent,state:'Recipient confirmed decryption'});
  return true;
 }
 const text=await inbox.decrypt(b.text,context(b.id,b.origin,self));
 if(history().length>=2000||db.get<Conversation>('conversation:'+b.id))return false;
 const receipt={...b,kind:'receipt' as const,id:randomUUID(),origin:self,recipient:b.origin,text:b.id,encryptionKey:inbox.publicKey};
 db.transaction(()=>{
  if(!accept(wire,true)||!accept(packet(receipt,key,publicKey),true))throw Error('Cannot store message and receipt');
  db.put('conversation:'+b.id,'conversation',{id:b.id,peer:b.origin,at:Date.now(),direction:'received',text,state:'Decrypted here'});
 });
 return true;
}
const server=createServer(socket=>{
 if(sockets.size>=16||!limiter.allow('ip:'+socket.remoteAddress,60,60)){socket.destroy();return;}
 sockets.add(socket);socket.setTimeout(5000,()=>socket.destroy());socket.on('close',()=>sockets.delete(socket));
 const frames=new Frames(socket);
 void(async()=>{
  const hello=await frames.read() as {nonce?:unknown};if(typeof hello.nonce!=='string'||hello.nonce.length!==36)throw Error('Invalid challenge');
  const proof=randomUUID();
  frames.write(signed({type:'challenge',nonce:hello.nonce,proof,time:Date.now()},key,publicKey));
  const participant=verifyResponse(await frames.read(),proof,'authenticate');
  if(participant.data.server!==self||participant.peer===self||!limiter.allow('proof:'+participant.peer,30,30))throw Error('Invalid participant');
  const challenge=randomUUID(),fix=here();frames.write(signed({type:'location',nonce:hello.nonce,challenge,time:Date.now(),...(fix?{position:[fix.latitude,fix.longitude,fix.accuracy,fix.timestamp]}:{})},key,publicKey));
  const response=verifyResponse(await frames.read(),challenge,'send');
  if(response.peer!==participant.peer||!limiter.allow('link:'+response.peer,30,30))throw Error('Rate limit');
  const decoded=decode(response.data.packet);if(!decoded)throw Error('Invalid packet');
  const accepted=await receive(decoded.wire,decoded.body);
  if(links.size<64)links.set(response.peer,{endpoint:{host:socket.remoteAddress!.replace('::ffff:',''),port:42420},at:Date.now()});
  frames.write(signed({type:'ack',nonce:hello.nonce,time:Date.now(),id:decoded.body.id,accepted},key,publicKey));socket.end();broadcast();
 })().catch(()=>socket.destroy());
});
server.listen(tcpPort,'0.0.0.0');
const discovery=new Discovery(self,tcpPort);
async function send(endpoint:Endpoint,row:StoredPacket){
 const decoded=decode(row.wire);
 if(!decoded)return false;
 const body=decoded.body;
 function blocked(reason:string){
  record(reason,body.root);
  return false;
 }
 if(body.policy!==policyDigest||body.dataset!==dataset)return blocked('Saved request uses an older map or policy. Cancel and create a new request.');
 if(!here())return blocked('Laptop location expired. Refresh location sharing.');
 if(!eligible(body,here()))return blocked('Laptop outside request scope or request closed.');
 let phase='Opening connection';
 let timedOut=false;
 const socket=createConnection(endpoint);sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.setTimeout(5000,()=>{timedOut=true;socket.destroy();});const frames=new Frames(socket);
 socket.once('connect',()=>{phase='Waiting for signed challenge';});
 try{
  const nonce=randomUUID();frames.write({nonce});
  const challenge=verifyResponse(await frames.read(),nonce,'challenge');
  if(challenge.peer===self||row.sent.includes(challenge.peer))return true;
  phase='Waiting for peer location';
  frames.write(signed({type:'authenticate',nonce:challenge.data.proof,server:challenge.peer,time:Date.now()},key,publicKey));
  const remote=verifyResponse(await frames.read(),nonce,'location');
  if(remote.peer!==challenge.peer)return blocked('Peer identity changed during authentication.');
  if(decoded.body.expires<=Date.now()||!eligible(decoded.body,here()))return blocked('Request expired, closed or laptop location no longer eligible.');
  const p=remote.data.position;const fix=Array.isArray(p)&&p.length===4?{latitude:p[0],longitude:p[1],accuracy:p[2],timestamp:p[3]} as Fix:undefined;
  if(!fix||!validFix(fix))return blocked('Peer has no fresh accurate location. Check phone GPS and automatic time.');
  if(!eligible(body,fix))return blocked('Peer outside search area after GPS uncertainty or region checks.');
  if(typeof remote.data.challenge!=='string')return blocked('Missing peer challenge. Check app versions.');
  phase='Waiting for storage acknowledgement';
  frames.write(signed({type:'send',nonce:remote.data.challenge,time:Date.now(),packet:{...row.wire,hop:row.wire.hop+1}},key,publicKey));
  const ack=verifyResponse(await frames.read(),nonce,'ack');
  if(ack.peer!==remote.peer||ack.data.id!==decoded.body.id||ack.data.accepted!==true)return blocked('Storage not confirmed by peer. Check its map, policy and queue.');
  row.sent.push(remote.peer);db.put('packet:'+decoded.body.id,'packet',row);links.set(remote.peer,{endpoint,at:Date.now()});record('Peer acknowledged storage',decoded.body.root,remote.peer);return true;
 }catch(error){
  const code=(error as NodeJS.ErrnoException)?.code;
  if(timedOut)return blocked(phase+' timed out. Check shared Wi-Fi and device isolation.');
  if(code==='ECONNREFUSED')return blocked('Peer refused connection. Start offline communication on the phone.');
  if(code==='EHOSTUNREACH'||code==='ENETUNREACH')return blocked('Peer unreachable on the local network.');
  if(error instanceof Error&&error.message==='Stale response')return blocked(phase+' failed. Check automatic clocks and app versions.');
  return blocked(phase+' failed. Check peer map status and version.');
 }finally{socket.destroy();}
}
const wss=new WebSocketServer({host:'127.0.0.1',port:bridgePort,maxPayload:16384,verifyClient:({origin}:{origin:string})=>/^https?:\/\/(localhost|127\.0\.0\.1):(5173|4173)$/.test(origin)});
function snapshot(){return {type:'native-state',self,enrollmentKey:createPublicKey(key).export({format:'pem',type:'spki'}),role:verifiedRole(authorities,ownCredential(),self),conversations:history().slice(-100),contacts:privateContacts().map(b=>({id:b.id,peer:b.origin})).filter((c,i,a)=>a.findIndex(other=>other.peer===c.peer)===i),location:!!here(),discovered:discovery.endpoints().length,peers:[...links].map(([id,v])=>({id,lastContact:v.at})),requests:db.list<Request>('request').map(r=>({...r,radius:routing.categories[r.category][r.stage],diagnostic:events.find(e=>e.id===r.id)?.kind})),messages:rows().flatMap(row=>{const v=decode(row.wire);return v&&!['chat','receipt'].includes(v.body.kind)?[{...v.body,verifiedRole:role(v.body),acknowledged:row.sent.length}]:[];}),events};}
const deskCode=String(randomInt(10000000,100000000));
const deskSockets=new WeakSet<WebSocket>();
const unlocked=new WeakSet<WebSocket>();
function deskSnapshot(){
 const fix=here();
 const observations=rows().flatMap(row=>{
  const decoded=decode(row.wire);
  if(!decoded||decoded.body.dataset!==dataset||decoded.body.policy!==policyDigest)return [];
  return [{body:decoded.body,role:role(decoded.body),copies:row.sent}];
 });
 return {type:'desk',self,role:verifiedRole(authorities,ownCredential(),self),ready:!!fix,at:Date.now(),
  devices:discovery.endpoints().length,contacts:[...links].map(([peer,v])=>({peer,at:v.at})),
  cases:rescueCases(observations,self,fix,regions)};
}
function broadcast(){
 let participant:string|undefined,desk:string|undefined;
 for(const ws of wss.clients){
  if(ws.readyState!==WebSocket.OPEN||ws.bufferedAmount>500000)continue;
  if(deskSockets.has(ws)){
   if(unlocked.has(ws))ws.send(desk??=JSON.stringify(deskSnapshot()));
  }else ws.send(participant??=JSON.stringify(snapshot()));
 }
}
function emit(r:Request,kind:Body['kind']){
 if(!r.body)return false;
 const b={...r.body,acceptedOffer:r.acceptedOffer,id:randomUUID(),stage:r.stage,kind,text:kind==='request'?r.text:'Request '+kind};
 if(!accept(packet(b,key,publicKey)))return false;
 r.body=b;db.put('request:'+r.id,'request',r);return true;
}
wss.on('connection',(ws,req)=>{
 ws.once('close',()=>{if(locations.delete(ws))broadcast();});
 const coordinator=req.url==='/desk';
 if(coordinator){deskSockets.add(ws);ws.send(JSON.stringify({type:'locked'}));}
 else ws.send(JSON.stringify(snapshot()));
 ws.on('message',async raw=>{try{
  const v=JSON.parse(raw.toString()) as Record<string,unknown>;
  if(coordinator){
   if(!unlocked.has(ws)){
    if(v.type!=='unlock'||!limiter.allow('desk-unlock',6,6)||v.code!==deskCode)throw Error('Check the terminal code. After repeated failures wait one minute.');
    unlocked.add(ws);ws.send(JSON.stringify(deskSnapshot()));return;
   }
   if(v.type!=='location'&&v.type!=='offer')throw Error('Only the requester can change a rescue outcome.');
  }
  if(v.type==='location'){if(v.fix===null)locations.delete(ws);else if(validFix(v.fix))locations.set(ws,v.fix);else throw Error('Location is stale or inaccurate');}
  else if(v.type==='request'){
   if(typeof v.text!=='string'||!v.text.trim()||v.text.length>1000||typeof v.category!=='string'||!['Medical','Rescue','Supplies','Other'].includes(v.category))throw Error('Enter a category and brief description');
   const description=v.text.trim();
   if(db.list<Request>('request').some(r=>r.text===description&&r.category===v.category&&!r.closure&&r.expires>Date.now()))throw Error('Already queued. Check your requests.');
   if(db.list<Request>('request').length>=100||!limiter.allow('local-request',3,3)||db.list<Request>('request').filter(r=>!r.closure&&r.expires>Date.now()).length>=10)throw Error('Request limit reached');
   const r:Request={id:randomUUID(),text:v.text.trim(),category:v.category,created:Date.now(),expires:Date.now()+routing.lifetimeMs,stage:0,state:'Awaiting location'};db.put('request:'+r.id,'request',r);
  }else if(v.type==='enroll'){
   if(typeof v.credential!=='string'||v.credential.length>8192)throw Error('Invalid credential');
   const credential=JSON.parse(v.credential);
   if(!verifiedRole(authorities,credential,self))throw Error('Credential rejected. Check device, authority, expiry and revocation data.');
   db.put('responder','credential',credential);
  }else if(v.type==='private'){
   const contact=privateContacts().find(b=>b.id===v.id);
   if(!contact?.encryptionKey||typeof v.text!=='string'||!limiter.allow('local-private',20,20))throw Error('Contact unavailable or message limit reached');
   const id=randomUUID(),peer=contact.origin,text=v.text.trim();
   const cipher=await encrypt(contact.encryptionKey,text,context(id,self,peer));
   const chat={...contact,id,kind:'chat' as const,recipient:peer,origin:self,text:cipher,encryptionKey:inbox.publicKey};
   if(history().length>=2000)throw Error('Conversation storage full');
   db.transaction(()=>{
    if(!accept(packet(chat,key,publicKey),true))throw Error('Message not queued. Check location and contact expiry.');
    db.put('conversation:'+id,'conversation',{id,peer,at:Date.now(),direction:'sent',text,state:'Queued · awaiting decryption receipt'});
   });
  }else if(v.type==='offer'){
   const request=rows().map(r=>decode(r.wire)?.body).find(b=>b!==undefined&&b.id===v.id&&b.kind==='request'&&b.origin!==self);
   if(request&&rows().some(row=>{
    const b=decode(row.wire)?.body;
    return b?.kind==='offer'&&b.origin===self&&b.root===request.root&&b.requester===request.requester;
   }))throw Error('This device has already offered help.');
   if(!request||closure(request)||!limiter.allow('local-offer',6,6))throw Error('Request unavailable');
   if(!accept(packet({...request,id:randomUUID(),origin:self,kind:'offer',credential:verifiedRole(authorities,ownCredential(),self)?ownCredential():undefined,text:'Volunteer offers assistance',encryptionKey:inbox.publicKey},key,publicKey)))throw Error('Offer not stored');
  }else if(v.type==='close'){
   if(typeof v.id!=='string'||!['accepted','cancelled','resolved'].includes(String(v.outcome)))throw Error('Invalid action');
   const r=db.get<Request>('request:'+v.id);if(!r||r.expires<=Date.now())throw Error('Request unavailable');
   if(v.outcome==='accepted'&&!rows().some(row=>{const b=decode(row.wire)?.body;return b!==undefined&&b.id===v.offerId&&b.kind==='offer'&&b.requester===self&&b.root===r.id&&b.created===r.created&&b.expires===r.expires&&b.stage<=r.stage&&b.category===r.category&&JSON.stringify(b.position)===JSON.stringify(r.body?.position);}))throw Error('Matching offer required');
   if(v.outcome==='resolved'&&r.state!=='accepted')throw Error('Accept assistance first');
   if(r.closure&&v.outcome!=='resolved')throw Error('Request already closed');
   if(v.outcome==='accepted')r.acceptedOffer=String(v.offerId);
   r.closure=v.outcome as Body['kind'];r.state=String(v.outcome);db.put('request:'+r.id,'request',r);if(r.body)emit(r,r.closure);
  }
  if(v.type==='private'||v.type==='request'||v.type==='offer'){
   ws.send(JSON.stringify({type:'saved',message:'Saved on this device. Delivery has not been confirmed.'}));
  }
  broadcast();
 }catch(e){ws.send(JSON.stringify({type:'error',message:e instanceof Error?e.message:'Operation failed'}));}});
});
function priority(row:StoredPacket){
 const body=JSON.parse(row.wire.body) as Body;
 if(['accepted','cancelled','resolved'].includes(body.kind))return 0;
 if(body.kind!=='request')return 1;
 return ['Rescue','Medical'].includes(body.category)?2:3;
}
let ticking=false;const backoff=new Map<string,{at:number;attempts:number}>();
const timer=setInterval(()=>void tick(),5000);
async function tick(){if(ticking)return;ticking=true;try{
 const now=Date.now();
 if(now-(db.get<{created:number}[]>('private-keys')?.[0]?.created??0)>=7*86400000)inbox=await mailbox(db,now);
 for(const m of history())if(now-m.at>7*86400000)db.remove('conversation:'+m.id);
 for(const r of db.list<StoredPacket>('packet'))if(r.expires<=now){const b=JSON.parse(r.wire.body) as Body;db.remove('packet:'+b.id);}
 for(const r of db.list<{id:string;expires:number}>('closed'))if(r.expires<=now)db.remove(r.id);
 for(const r of db.list<Request>('request')){
  if(r.expires<=now){if(now-r.expires>7*86400000)db.remove('request:'+r.id);else if(!r.closure&&r.state!=='Expired'){r.state='Expired';db.put('request:'+r.id,'request',r);}continue;}
  if(r.closure){if(r.body&&r.body.kind!==r.closure)emit(r,r.closure);continue;}
  if(!r.body){const fix=here();const region=fix&&resolveRegion(fix,boundaries);if(!fix||!region)continue;r.created=now;r.body={version:1,id:randomUUID(),root:r.id,origin:self,requester:self,kind:'request',text:r.text,category:r.category,created:r.created,expires:r.expires,position:[fix.latitude,fix.longitude,fix.accuracy,fix.timestamp],stage:0,dataset,region,strictRegion:routing.strictRegion,encryptionKey:inbox.publicKey,policy:policyDigest};if(!emit(r,'request'))continue;r.state='Searching';db.put('request:'+r.id,'request',r);}
  const interval=['Medical','Rescue'].includes(r.category)?routing.urgentExpansionMs:routing.expansionMs;const offers=rows().map(row=>decode(row.wire)?.body).filter((b):b is Body=>!!b&&b.kind==='offer'&&b.requester===self&&b.root===r.id&&b.created===r.created&&b.expires===r.expires&&b.stage<=r.stage&&b.category===r.category&&JSON.stringify(b.position)===JSON.stringify(r.body?.position));
  const delay=offers.some(b=>role(b))?1:0;
  const stage=Math.min(3,Math.floor((now-r.created)/interval)-delay);if(stage>r.stage&&rows().length<450){r.stage=stage;if(!emit(r,'request'))continue;r.state='Expanding';db.put('request:'+r.id,'request',r);}
 }
 for(const [id,v]of links)if(now-v.at>120000)links.delete(id);
 const targets=[...discovery.endpoints(),...[...links.values()].map(l=>l.endpoint)];const unique=[...new Map(targets.map(e=>[e.host+':'+e.port,e])).values()].slice(0,16);
 let attempts=0;
 for(const r of rows().sort((a,b)=>priority(a)-priority(b))){
  const b=decode(r.wire)?.body;if(!b||r.wire.hop>=routing.maxHops||r.sent.length>=routing.replication||['request','offer'].includes(b.kind)&&closure(b))continue;
  for(const target of unique){if([...links].some(([id,l])=>r.sent.includes(id)&&l.endpoint.host===target.host&&l.endpoint.port===target.port))continue;if(attempts>=16||r.sent.length>=routing.replication)break;const id=b.id+target.host+target.port,prior=backoff.get(id);if(prior&&prior.at>now)continue;attempts++;const ok=await send(target,r);if(ok)backoff.delete(id);else{const n=Math.min(6,(prior?.attempts??0)+1);backoff.set(id,{at:now+Math.min(120000,2000*2**n),attempts:n});}}
 }
 if(backoff.size>8192)backoff.clear();broadcast();
 }catch{record('Persistence or network operation failed');}finally{ticking=false;}}
function shutdown(){clearInterval(timer);discovery.close();for(const socket of sockets)socket.destroy();server.close();wss.close();db.close();}
process.on('SIGINT',()=>{shutdown();process.exit(0);});process.on('SIGTERM',()=>{shutdown();process.exit(0);});
wss.on('listening',()=>console.log('Native-compatible desktop service ready. Rescue desk code '+deskCode));
