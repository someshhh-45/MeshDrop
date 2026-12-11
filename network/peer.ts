import {closureScope,closureExpiry,matchesRequest,stageId} from "./requestLifecycle";

import { eligible, labLocation, nextStage, stages, validCenter, type Scope, type Location } from "./geo";
import {createLocationService} from "./location";
import {signLocation,verifyLocation} from "./locationReport";
import {fallbackHops} from "./locationConfidence";
import { policy, GENERAL, validGroup, isPriority, type Priority } from "./policy";
import { createRateLimiter } from "./rateLimiter";
import { encryptedStorage } from "./encryptedStorage";
import { validEnvelope, type Envelope, type ChatMessage } from "./message";
import { signEnvelope, verifyEnvelope } from "./signatures";
import { createLibp2p } from "libp2p";
import { generateKeyPair, privateKeyFromProtobuf, privateKeyToProtobuf } from "@libp2p/crypto/keys";
import { mdns } from "@libp2p/mdns";
import { gossipsub } from "@libp2p/gossipsub";
import { WebSocketServer, WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tcp } from "@libp2p/tcp";
import { noise } from "@libp2p/noise";
import { yamux } from "@libp2p/yamux";
import { identify } from "@libp2p/identify";
import { multiaddr } from "@multiformats/multiaddr";

const targetAddress = process.argv[2];
const labMode = process.env.MESH_LAB === "1";
const labPort = Number(process.env.MESH_BRIDGE_PORT ?? 8787);
if (labMode && ![8787,8788,8789,8790].includes(labPort)) throw new Error("Lab bridge must be 8787–8790");
const protocol = "/meshdrop/chat/1.0.0";
const relayProtocol = "/meshdrop/bounded/6.0.0";
const locationProtocol="/meshdrop/location/2.0.0";
const traceTopic = "meshdrop/trace/1.0.0";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const locations=createLocationService(process.env.MESH_BOUNDARIES ?? "data/india-adm1.geojson");
const directory = join(".meshdrop", labMode ? "lab" : "peer", String(labPort));
mkdirSync(directory, { recursive: true, mode: 0o700 });
const {read:readArray,write:writeAtomic}=encryptedStorage(directory);
const keyFile = join(directory, "identity.key");
async function loadIdentity() {
  try { return privateKeyFromProtobuf(readFileSync(keyFile)); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const key = await generateKeyPair("Ed25519");
    try { writeFileSync(keyFile, privateKeyToProtobuf(key), { mode: 0o600, flag: "wx" }); return key; }
    catch (err) { if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err; return privateKeyFromProtobuf(readFileSync(keyFile)); }
  }
}
const identity = await loadIdentity();
const peer = await createLibp2p({
  privateKey: identity,
  addresses: {
    listen: [labMode ? `/ip4/127.0.0.1/tcp/${labPort+1000}` : (process.env.MESH_LISTEN_ADDRESS ?? "/ip4/0.0.0.0/tcp/0")],
  },
  transports: [tcp()],
  peerDiscovery: labMode ? [] : [mdns({ serviceTag: "_meshdrop._udp.local" })],
  connectionEncrypters: [noise()],
  streamMuxers: [yamux()],
  services: {
    identify: identify(),
    pubsub: gossipsub(),
  },
});

const telemetryTopic = "meshdrop/topology/1.0.0";

const pubsub = peer.services.pubsub;

const bridgePort = Number(
  process.env.MESH_BRIDGE_PORT ?? 8787,
);

const wss = new WebSocketServer({
  host: "127.0.0.1",
  port: bridgePort,
  maxPayload: 32768,
  verifyClient: ({ origin }: {origin: string}) => !origin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin),
});


const groups=new Set<string>([GENERAL]);
const groupFile=join(directory,"incidents.json");
try{const rows=readArray(groupFile);if(!Array.isArray(rows))throw Error("Invalid incidents");for(const id of rows.slice(0,32))if(validGroup(id))groups.add(id);}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
function saveGroups(){writeAtomic(groupFile,[...groups]);}
function sendGroups(){for(const client of wss.clients)if(client.readyState===WebSocket.OPEN)client.send(JSON.stringify({type:"groups",groups:[...groups]}));}
const history = new Map<string, ChatMessage>();
function deliverToBrowsers(message: ChatMessage) {
  if(message.scope&&!scopeEligible(message.scope))return;
  if(message.scope&&message.scope.kind!=="close"&&isClosed(message.scope))return;
  if (history.has(message.id)) return;
  history.set(message.id, message);
  if (history.size > 500) history.delete(history.keys().next().value!);
  if(!groups.has(message.group??GENERAL))return;
  const payload = JSON.stringify({ type: "message", message });
  let count = 0;
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
      count++;
    }
  }
  console.log(`[bridge:${bridgePort}] Message ${message.id} sent to ${count} browser(s)`);
}

const topology = new Map<string, { id: string; neighbors: string[]; groups: string[]; labPort?: number; observedAt: number }>();
type Trace = { id: string; origin: string; observer: string; kind: string; timestamp: number; from?: string; hop?: number; maxHops?: number; group?: string };
const activity: Trace[] = [];
const self = peer.peerId.toString();
const security = { verified: 0, invalid: 0, duplicates: 0, rateLimited: 0, capacityRejected: 0, priorityRejected: { normal: 0, important: 0, sos: 0 } };
const limiter=createRateLimiter();
function allow(key:string,capacity:number,perMinute:number,countRejection=true){
  const allowed=limiter.allow(key,capacity,perMinute);
  if(!allowed&&countRejection)security.rateLimited++;
  return allowed;
}
function updateTopology() {
  topology.set(self, { id: self, neighbors: peer.getPeers().map(p => p.toString()), groups:[...groups], labPort:labMode?labPort:undefined, observedAt: Date.now() });
  for (const [id, row] of topology) if (Date.now() - row.observedAt > 20000) topology.delete(id);
}
function ownLocation(){return labMode?labLocation(labPort):locations.get();}
function scopeEligible(scope:Scope){const here=ownLocation();return (labMode?scope.center.mode===undefined:scope.center.mode==="gps"&&locations.validateCenter(scope.center))&&eligible(scope,here);}
async function locationForPeer(id:string):Promise<Location|undefined>{
  if(labMode){const row=topology.get(id);return row&&Date.now()-row.observedAt<=20000&&row.labPort!==undefined?labLocation(row.labPort):undefined;}
  const target=peer.getPeers().find(p=>p.toString()===id);
  if(!target||!locations.get())return undefined;
  const nonce=randomUUID();
  try{
    const stream=await peer.dialProtocol(target,locationProtocol,{signal:AbortSignal.timeout(3000)});
    try{return await new Promise<Location|undefined>(resolve=>{
      let buffer="",done=false,verifying=false;const decode=new TextDecoder();
      const finish=(value?:Location)=>{if(done)return;done=true;clearTimeout(timer);stream.removeEventListener("message",onMessage);stream.removeEventListener("close",onClose);resolve(value);};
      const onClose=()=>finish();
      const onMessage=(event:{data:{subarray():Uint8Array}})=>{
        if(done||verifying)return;
        buffer+=decode.decode(event.data.subarray(),{stream:true});
        if(buffer.length>2048){finish();return;}
        if(!buffer.includes("\n"))return;
        verifying=true;
        try{const value:unknown=JSON.parse(buffer.split("\n")[0]);void verifyLocation(value,id,nonce).then(fix=>finish(locations.resolve(fix))).catch(()=>finish());}catch{finish();}
      };
      const timer=setTimeout(()=>finish(),3000);
      stream.addEventListener("message",onMessage);stream.addEventListener("close",onClose);
      stream.send(encoder.encode(JSON.stringify({nonce})+"\n"));
    });}finally{void stream.close().catch(()=>{});}
  }catch{return undefined;}
}
function snapshot() {
  updateTopology();
  return JSON.stringify({ type: "monitor", nodes: [...topology.values()], activity, dtn: dtnStats(), security });
}
function broadcastMonitor() {
  const data = snapshot();
  for (const client of wss.clients) if (client.readyState === WebSocket.OPEN) client.send(data);
}
function recordTrace(row: Trace) {
  if (activity.some(x => x.id === row.id && x.observer === row.observer && x.kind === row.kind && x.from === row.from && x.hop === row.hop)) return;
  activity.unshift(row);
  if (activity.length > 300) activity.pop();
  broadcastMonitor();
}
function observe(id: string, origin: string, kind: string, from?: string, hop?: number, maxHops?: number) {
  const row: Trace = { id, origin, observer: self, kind, timestamp: Date.now(), from, hop, maxHops, group:store.get(origin+":"+id)?.message.group };
  recordTrace(row);
  void pubsub.publish(traceTopic, encoder.encode(JSON.stringify(row))).catch(() => {});
}
pubsub.subscribe(traceTopic);

type Stored = { message: Envelope; previous?: string; sent: string[]; ackVersion?: number };
const store = new Map<string, Stored>();
const file = join(directory, "geo-messages.json");
const keyOf = (m: Envelope) => m.origin + ":" + m.id;
let expiredCount = 0;
function persist() {
  writeAtomic(file,[...store.values()]);
}
function prune() {
  let changed = false;
  for (const [key,row] of store) if (row.message.expiresAt <= Date.now()) {
    store.delete(key); expiredCount++; changed = true;
  }
  if (changed) persist();
}
// A separate, bounded admission queue; entries have not entered the mesh yet.
const admission = new Map<string, Envelope>();
const admissionFile = join(directory,"geo-urgent-queue.json");
const admissionLimits = { important: 20, sos: 10 } as const;
const outcomes = new Map<string, { id: string; priority: Priority; state: string; at: number; text?: string }>();
let queueExpired = 0;
function saveAdmission() {
  writeAtomic(admissionFile,[...admission.values()]);
}
function publishStatus(message: Envelope, state: string) {
  const row = {id:message.id,priority:message.priority,group:message.group,state,at:Date.now(),text:message.text};
  outcomes.set(message.id,row);
  if(outcomes.size>100)outcomes.delete(outcomes.keys().next().value!);
  for(const client of wss.clients)if(client.readyState===WebSocket.OPEN)client.send(JSON.stringify({type:"admission-status",...row}));
}
try {
  const rows = readArray(admissionFile);
  if(!Array.isArray(rows))throw new Error("Invalid urgent queue");
  for(const message of rows.slice(0,30)){
    if(!validEnvelope(message)||message.origin!==self||message.hop!==0||message.priority==="normal"||!(await verifyEnvelope(message)))continue;
    if(store.has(keyOf(message)))continue;
    if([...admission.values()].filter(m=>m.priority===message.priority).length>=admissionLimits[message.priority])continue;
    admission.set(message.id,message);
    publishStatus(message,"queued");
  }
}catch(error){if((error as NodeJS.ErrnoException).code!=="ENOENT")throw error;}
function enqueue(message: Envelope) {
  if(message.priority==="normal")return "Normal rate limit exceeded";
  const same=admission.get(message.id);
  if(same){publishStatus(same,"queued");return null;}
  const normalize=(text:string)=>text.trim().replace(/\s+/g," ").toLowerCase();
  if([...admission.values()].some(m=>m.priority===message.priority&&m.group===message.group&&m.maxHops===message.maxHops&&normalize(m.text)===normalize(message.text)))return "Identical urgent message already queued";
  if([...admission.values()].filter(m=>m.priority===message.priority).length>=admissionLimits[message.priority])return "Urgent queue full — message not sent";
  admission.set(message.id,message);
  try{saveAdmission();}catch(error){admission.delete(message.id);console.error("Queue storage failed",error);return "Could not save urgent message";}
  publishStatus(message,"queued");
  broadcastMonitor();
  return null;
}
let admitting=false;
async function drainAdmission(){
  if(admitting)return;
  admitting=true;
  try{
    for(const message of [...admission.values()].sort((a,b)=>policy[b.priority].rank-policy[a.priority].rank||a.timestamp-b.timestamp)){
      if(message.expiresAt<=Date.now()){
        admission.delete(message.id);
        try{saveAdmission();}catch(error){admission.set(message.id,message);throw error;}
        queueExpired++;publishStatus(message,"expired");continue;
      }
      const limits=policy[message.priority];
      if(!allow("local:"+message.priority,limits.burst,limits.refill,false))continue;
      if(!(await accept(message)))continue;
      admission.delete(message.id);
      try{saveAdmission();}catch(error){admission.set(message.id,message);throw error;}
      publishStatus(message,"stored — awaiting peer acknowledgement");
    }
  }catch(error){console.error("Admission retry failed",error);}
  finally{admitting=false;broadcastMonitor();}
}
const admissionTimer=setInterval(()=>void drainAdmission(),1000);
function dtnStats() {
  const rows = [...store.values()];
  return { queued: { important: [...admission.values()].filter(m=>m.priority==="important").length, sos: [...admission.values()].filter(m=>m.priority==="sos").length }, queueExpired, priorityStored: { normal: rows.filter(r=>r.message.priority==="normal").length, important: rows.filter(r=>r.message.priority==="important").length, sos: rows.filter(r=>r.message.priority==="sos").length }, stored: rows.length, relayable: rows.filter(r=>r.message.hop<r.message.maxHops && r.message.expiresAt>Date.now()).length, sentLinks: rows.reduce((n,r)=>n+r.sent.length,0), pendingLinks: rows.reduce((n,r)=>n+(r.message.hop<r.message.maxHops ? peer.getPeers().filter(p=>p.toString()!==r.previous && p.toString()!==r.message.origin && !r.sent.includes(p.toString())).length : 0),0), expired: expiredCount };
}
const inFlight = new Set<string>();
let flushing = false;
async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    prune();
    for (const row of [...store.values()].sort((a,b)=>policy[b.message.priority].rank-policy[a.message.priority].rank || a.message.timestamp-b.message.timestamp)) await forward(row.message, row.previous);
    broadcastMonitor();
  } catch (error) { console.error("DTN flush:", error); }
  finally { flushing = false; }
}
const dtnTimer = setInterval(() => void flush(), 5000);
type Search = import("./requestLifecycle").Search;
const searches=new Map<string,Search>();
const searchFile=join(directory,"geo-searches.json");
const closedFile=join(directory,"closed-requests.json");
const closed=new Map<string,number>();
for(const entry of readArray(closedFile)){if(Array.isArray(entry)&&typeof entry[0]==="string"&&typeof entry[1]==="number"&&entry[1]>Date.now())closed.set(entry[0],entry[1]);}
function closureKey(scope:Scope){return scope.requester+":"+scope.root;}
function isClosed(scope:Scope){return (closed.get(closureKey(scope))??0)>Date.now();}
function markClosed(scope:Scope,expiry:number){for(const [k,v] of closed)if(v<=Date.now())closed.delete(k);if(closed.size>=2000&&!closed.has(closureKey(scope)))throw Error("Closure storage capacity reached");closed.set(closureKey(scope),expiry);writeAtomic(closedFile,[...closed]);}
function saveSearches(){writeAtomic(searchFile,[...searches.values()]);}
for(const value of readArray(searchFile).slice(0,10)){
  if(!value||typeof value!=="object")continue;
  const s=value as Search;
  if(typeof s.root==="string"&&/^[a-zA-Z0-9-]{1,64}$/.test(s.root)&&typeof s.text==="string"&&s.text.length<=4096&&Number.isFinite(s.started)&&s.started<=Date.now()&&Date.now()-s.started<30*60000&&Number.isInteger(s.stage)&&s.stage>=0&&s.stage<stages.length&&typeof s.paused==="boolean"&&(labMode||validCenter(s.center)&&s.center.mode==="gps"))searches.set(s.root,s);
}
try {
  const rows = readArray(file);
  if (!Array.isArray(rows)) throw new Error("Invalid message store");
  for (const value of rows.slice(0,500)) {
    if (!value || typeof value !== "object") continue;
    const row = value as Stored;
    if (validEnvelope(row.message) && Array.isArray(row.sent) && row.sent.every((s: unknown) => typeof s === "string")) {
      if (!(await verifyEnvelope(row.message))) continue;
      if (row.message.hop === 0 && row.message.origin !== self) continue;
      if (row.ackVersion !== 3) { row.sent = []; row.ackVersion = 3; }
      store.set(keyOf(row.message), row);
      deliverToBrowsers(row.message);
    }
  }
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}
function publishSearch(s:Search){for(const client of wss.clients)if(client.readyState===WebSocket.OPEN)client.send(JSON.stringify({type:"geo-search",...s}));}
async function sendStage(s:Search, stage:number){
  const center=s.center??(labMode?labLocation(labPort):undefined);
  if(!center||s.paused||!ownLocation())return false;
  const scope:Scope={root:s.root,center,stage,kind:"request",requester:self};
  const message:Envelope={id:stageId(s.root,stage),origin:self,sender:labMode?"Lab help request":"Local help request",text:s.text,timestamp:s.started,expiresAt:s.started+30*60000,maxHops:stages[stage].hops,hop:0,priority:"sos",group:GENERAL,scope};
  await signEnvelope(message,identity);
  if(!(await accept(message)))return false;
  s.stage=stage;saveSearches();publishSearch(s);return true;
}
async function closeSearch(s:Search,outcome:"accepted"|"cancelled"){
  const scope=closureScope(s,self);
  if(!scope||closureExpiry(s)<=Date.now())return false;
  s.paused=true;s.outcome=outcome;saveSearches();publishSearch(s);
  const message:Envelope={id:s.root+"-close",origin:self,sender:"Requester",text:outcome==="accepted"?"Assistance accepted":"Request cancelled",timestamp:s.started,expiresAt:closureExpiry(s),maxHops:stages[scope.stage].hops,hop:0,priority:"sos",group:GENERAL,scope};
  await signEnvelope(message,identity);
  return accept(message);
}
let expanding=false;
async function expandSearches(){
  if(expanding)return;
  expanding=true;
  try{for(const s of searches.values()){
    if(Date.now()-s.started>=30*60000){searches.delete(s.root);saveSearches();continue;}
    if(!labMode&&s.paused&&s.outcome&&s.outcome!=="expired"&&s.center&&!isClosed({root:s.root,center:s.center,stage:s.stage,kind:"close",requester:self})){await closeSearch(s,s.outcome);continue;}
    const next=nextStage(s.stage,Date.now()-s.started,s.paused);
    if(next!==undefined)await sendStage(s,next);
  }}catch(error){console.error("Geographic expansion failed",error);}finally{expanding=false;}
}
const geoTimer=setInterval(()=>void expandSearches(),1000);
async function forward(message: Envelope, previous?: string) {
  if(message.scope&&!scopeEligible(message.scope))return;
  if(message.scope&&message.scope.kind!=="close"&&isClosed(message.scope))return;
  if(!labMode&&message.scope?.kind==="request"&&message.origin===self&&searches.get(message.scope.root)?.paused)return;
  if (message.hop >= message.maxHops || message.expiresAt <= Date.now()) return;
  const row = store.get(keyOf(message));
  if (!row) return;
  const next = { ...message, hop: message.hop + 1 };
  await Promise.allSettled(peer.getPeers().filter(p => p.toString() !== previous && p.toString() !== message.origin && !row.sent.includes(p.toString())).map(async target => {
    const id = target.toString();
    if(message.scope&&!eligible(message.scope,await locationForPeer(id)))return;
    if(message.scope&&message.scope.kind!=="close"&&isClosed(message.scope))return;
    const flight = keyOf(message) + ":" + id;
    if (inFlight.has(flight)) return;
    inFlight.add(flight);
    try {
      if (message.expiresAt <= Date.now() || !peer.getPeers().some(p=>p.toString()===id)) return;
      const stream = await peer.dialProtocol(target, relayProtocol, { signal: AbortSignal.timeout(5000) });
      let buffer = "";
      const ack = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => finish(new Error("ACK timeout")), 5000);
        const finish = (error?: Error) => {
          clearTimeout(timer);
          stream.removeEventListener("message", onMessage);
          stream.removeEventListener("close", onClose);
          if(error) reject(error); else resolve();
        };
        const onClose = () => finish(new Error("Stream closed before ACK"));
        const onMessage = (event: {data:{subarray():Uint8Array}}) => {
          buffer += new TextDecoder().decode(event.data.subarray());
          if (buffer.length > 4096) { finish(new Error("Invalid ACK")); return; }
          if (!buffer.includes("\n")) return;
          try {
            const value = JSON.parse(buffer.split("\n")[0]);
            if (value.type !== "ack" || value.id !== next.id || value.origin !== next.origin || value.hop !== next.hop) throw new Error("Invalid ACK");
            finish();
          } catch { finish(new Error("Invalid ACK")); }
        };
        stream.addEventListener("message", onMessage);
        stream.addEventListener("close", onClose);
      });
      try { stream.send(encoder.encode(JSON.stringify(next) + "\n")); await ack; }
      finally { await stream.close().catch(() => {}); }
      row.sent.push(id);
      try { persist(); } catch (error) { row.sent.pop(); throw error; }
      observe(message.id, message.origin, "acknowledged", id, next.hop, next.maxHops);
      if(message.origin===self&&message.hop===0)publishStatus(message,"acknowledged by at least one peer");
    } catch { observe(message.id, message.origin, "send-failed", id, next.hop, next.maxHops); }
    finally { inFlight.delete(flight); }
  }));
}
async function accept(message: Envelope, previous?: string) {
  if (!validEnvelope(message) || (message.scope&&!scopeEligible(message.scope))) { security.invalid++; return false; }
  if (!(await verifyEnvelope(message))) { security.invalid++; return false; }
  prune();
  if(message.scope&&message.scope.kind!=="close"&&isClosed(message.scope))return false;
  const key = keyOf(message);
  if (store.has(key)) {
    if (store.get(key)!.message.signature !== message.signature) { security.invalid++; return false; }
    security.duplicates++; return true;
  }
  const limits = policy[message.priority];
  if (message.origin !== self && !allow("origin:"+message.origin+":"+message.priority,limits.remote,limits.remote)) { security.priorityRejected[message.priority]++; return false; }
  if (store.size >= 500 || [...store.values()].filter(r=>r.message.priority===message.priority).length >= limits.storage) { security.capacityRejected++; security.priorityRejected[message.priority]++; return false; }
  store.set(key, { message, previous, sent: [], ackVersion: 3 });
  try { persist(); } catch (error) { store.delete(key); console.error("DTN storage failed:",error); return false; }
  if(message.scope?.kind==="close"){try{markClosed(message.scope,message.expiresAt);}catch(error){store.delete(key);persist();console.error("Closure persistence failed",error);return false;}}
  security.verified++;
  if(message.scope?.kind==="offer"&&message.scope.requester===self){const search=searches.get(message.scope.root);if(labMode&&search&&message.origin!==self&&message.scope.center.region===(search.center??labLocation(labPort))?.region){search.paused=true;saveSearches();publishSearch(search);}}
  deliverToBrowsers(message);
  observe(message.id, message.origin, previous ? "received" : "published", previous, message.hop, message.maxHops);
  if (message.hop === message.maxHops) observe(message.id, message.origin, "hop-limit", previous, message.hop, message.maxHops);
  else void forward(message, previous);
  return true;
}
await peer.handle(locationProtocol,async(stream,connection)=>{
  const id=connection.remotePeer.toString();
  let handled=false,buffer="";
  const timer=setTimeout(()=>{handled=true;void stream.close().catch(()=>{});},4000);
  stream.addEventListener("close",()=>clearTimeout(timer));
  stream.addEventListener("message",event=>{
    if(handled)return;
    buffer+=decoder.decode(event.data.subarray());
    if(buffer.length>128){handled=true;void stream.close().catch(()=>{});return;}
    if(!buffer.includes("\n"))return;
    handled=true;
    try{
      const request=JSON.parse(buffer.split("\n")[0]);
      if(labMode||typeof request.nonce!=="string"||!/^[a-f0-9-]{36}$/.test(request.nonce)||!allow("location:"+id,60,60,false))throw Error("Invalid location request");
      void signLocation(identity,self,request.nonce,locations.get()??null).then(report=>stream.send(encoder.encode(JSON.stringify(report)+"\n"))).catch(()=>void stream.close().catch(()=>{}));
    }catch{void stream.close().catch(()=>{});}
  });
});
await peer.handle(relayProtocol, async (stream, connection) => {
  let buffer = "";
  const decode = new TextDecoder();
  const previous = connection.remotePeer.toString();
  let handled = false;
  stream.addEventListener("message", event => {
    if (handled) return;
    buffer += decode.decode(event.data.subarray(), { stream: true });
    if (buffer.length > 32768) { handled = true; security.invalid++; buffer = ""; void stream.close().catch(() => {}); return; }
    const end = buffer.indexOf("\n");
    if (end < 0) return;
    handled = true;
    if (!allow("link-total:"+previous,180,180)) { void stream.close().catch(()=>{}); return; }
    const frame = buffer.slice(0, end);
    buffer = "";
    try {
      const value = JSON.parse(frame);
      if (validEnvelope(value) && value.hop >= 1 && value.origin !== self && (value.hop !== 1 || value.origin === previous)) {
        const cap = value.priority==="sos" ? 30 : value.priority==="important" ? 40 : 110;
        if (!allow("link:"+previous+":"+value.priority,cap,cap)) { security.priorityRejected[value.priority]++; void stream.close().catch(()=>{}); return; }
        void accept(value, previous).then(ok => { if (ok) stream.send(encoder.encode(JSON.stringify({ type: "ack", id: value.id, origin: value.origin, hop: value.hop }) + "\n")); }).catch(error => console.warn("ACK failed:", error));
      } else security.invalid++;
    } catch { security.invalid++; }
  });
});
async function announceTopology() {
  updateTopology();
  broadcastMonitor();
  try { await pubsub.publish(telemetryTopic, encoder.encode(JSON.stringify(topology.get(self)))); } catch { /* no subscribers yet */ }
}
pubsub.subscribe(telemetryTopic);
const monitorTimer = setInterval(() => void announceTopology(), 4000);

function broadcastPeerStatus() {
  const payload = JSON.stringify({
    type: "peer-status",
    peerCount: peer.getPeers().length,
    peers: peer.getPeers().map(id => id.toString()),
    peerId: peer.peerId.toString(),
  });

  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}


wss.on("connection", (socket) => {
  console.log(`[bridge:${bridgePort}] Browser connected; replaying ${history.size} message(s)`);

  socket.send(
    JSON.stringify({
      type: "status",
      status: "connected",
      labMode,
      peerId: peer.peerId.toString(),
      peerCount: peer.getPeers().length,
      peers: peer.getPeers().map(id => id.toString()),
    }),
  );


  socket.send(JSON.stringify({type:"groups",groups:[...groups]}));
  socket.send(snapshot());
  for(const search of searches.values())socket.send(JSON.stringify({type:"geo-search",...search}));
  for(const row of outcomes.values())socket.send(JSON.stringify({type:"admission-status",...row}));
  for (const message of history.values()) {
    if(!groups.has(message.group??GENERAL)||message.scope&&!scopeEligible(message.scope)||message.scope&&message.scope.kind!=="close"&&isClosed(message.scope))continue;
    socket.send(JSON.stringify({ type: "message", message }));
  }

socket.on("message", async (raw) => {
  try {
    const payload = JSON.parse(raw.toString());

    if(payload.type==="location-update"&&!labMode){
      const fix=locations.update(payload.fix);
      if(fix)for(const row of store.values())if(row.message.scope&&row.message.expiresAt>Date.now())deliverToBrowsers(row.message);
      socket.send(JSON.stringify({type:"location-status",ready:!!fix,region:fix?.region,reason:fix?"Location ready":locations.ready?"Location unavailable, inaccurate or outside known boundaries":"Offline boundary dataset missing"}));
      return;
    }
    if(payload.type==="location-clear"&&!labMode){locations.clear();return;}
    if(payload.type==="geo-command"&&!labMode){
      const reject=(reason:string)=>socket.send(JSON.stringify({type:"publish-rejected",reason}));
      if(payload.action==="start"){
        const center=locations.get();
        if(!center){reject("No reliable location. Use limited emergency broadcast if you accept that geographical boundaries cannot be guaranteed.");return;}
        if(typeof payload.text!=="string"||!payload.text.trim()||payload.text.length>4096||searches.size>=10||!allow("local:sos",policy.sos.burst,policy.sos.refill)){reject("Invalid request or search capacity reached");return;}
        const s:Search={root:randomUUID(),text:payload.text.trim(),started:Date.now(),stage:0,paused:false,center};
        searches.set(s.root,s);
        if(!(await sendStage(s,0))){searches.delete(s.root);reject("Request was not stored");}
      }else if(payload.action==="fallback"){
        if(typeof payload.text!=="string"||!payload.text.trim()||payload.text.length>4000){reject("Enter an assistance request");return;}
        const message:Envelope={id:randomUUID(),origin:self,sender:"Emergency fallback",text:"[Location unverified — limited broadcast] "+payload.text.trim(),timestamp:Date.now(),expiresAt:Date.now()+5*60000,maxHops:fallbackHops(),hop:0,priority:"sos",group:GENERAL};
        await signEnvelope(message,identity);
        if(!allow("local:sos",policy.sos.burst,policy.sos.refill)||!(await accept(message))){
          const reason=enqueue(message);if(reason)reject(reason);
        }else publishStatus(message,"stored — awaiting peer acknowledgement");
      }else if(payload.action==="offer"){
        const row=[...store.values()].filter(r=>r.message.scope?.root===payload.root&&r.message.scope?.kind==="request"&&r.message.origin!==self&&r.message.expiresAt>Date.now()).sort((a,b)=>b.message.scope!.stage-a.message.scope!.stage)[0];
        if(!row?.message.scope||!allow("local:sos",policy.sos.burst,policy.sos.refill)){reject("Request unavailable or rate limit reached");return;}
        const scope:Scope={...row.message.scope,kind:"offer"};
        const message:Envelope={id:randomUUID(),origin:self,sender:"Unverified responder",text:"Assistance offered",timestamp:Date.now(),expiresAt:row.message.expiresAt,maxHops:stages[scope.stage].hops,hop:0,priority:"sos",group:GENERAL,scope};
        await signEnvelope(message,identity);if(!(await accept(message)))reject("Offer was not stored");
      }else if(payload.action==="accept-offer"){
        const s=searches.get(payload.root);
        const row=[...store.values()].find(r=>r.message.id===payload.offerId&&r.message.scope?.kind==="offer"&&r.message.scope.root===payload.root&&r.message.scope.requester===self&&r.message.origin!==self&&r.message.expiresAt>Date.now());
        if(!s||s.paused||!row?.message.scope||!matchesRequest(s,row.message.scope,self)){reject("No matching active assistance offer");return;}
        if(!(await closeSearch(s,"accepted")))reject("Local search stopped; closure delivery pending");
      }else if(payload.action==="stop"){const s=searches.get(payload.root);if(s&&!s.paused&&!(await closeSearch(s,"cancelled")))reject("Local search stopped; closure delivery pending");}
      return;
    }
    if(payload.type==="group-command"){
      const id=payload.group;
      if(!validGroup(id)||!["join","leave"].includes(payload.action)){socket.send(JSON.stringify({type:"publish-rejected",reason:"Invalid incident ID"}));return;}
      const wasMember=groups.has(id);
      if(payload.action==="join"){
        if(!wasMember&&groups.size>=32){socket.send(JSON.stringify({type:"publish-rejected",reason:"Incident membership limit reached"}));return;}
        groups.add(id);
      }else{
        if(id===GENERAL){socket.send(JSON.stringify({type:"publish-rejected",reason:"General is always available"}));return;}
        groups.delete(id);
      }
      try{saveGroups();}catch(e){if(wasMember)groups.add(id);else groups.delete(id);throw e;}
      sendGroups();
      if(payload.action==="join")for(const message of history.values())if(message.group===id)for(const client of wss.clients)if(client.readyState===WebSocket.OPEN)client.send(JSON.stringify({type:"message",message}));
      void announceTopology();
      return;
    }
    if (payload.type === "lab-command") {
      if (!labMode) return;
      const reply = (ok: boolean, error?: string) => socket.send(JSON.stringify({ type: "lab-result", requestId: payload.requestId, ok, error }));
      try {
        if(payload.action==="geo-start"){
          if(typeof payload.root!=="string"||!/^[a-zA-Z0-9-]{1,64}$/.test(payload.root)||searches.size>=10||searches.has(payload.root))throw Error("Invalid or full search");
          if(!allow("local:sos",policy.sos.burst,policy.sos.refill))throw Error("SOS rate limit exceeded");
          const s:Search={root:payload.root,text:"Lab geographic assistance request",started:Date.now(),stage:0,paused:false};
          searches.set(s.root,s);
          if(!(await sendStage(s,0))){searches.delete(s.root);throw Error("Could not store search");}
        }else if(payload.action==="geo-offer"){
          const row=[...store.values()].filter(r=>r.message.scope?.root===payload.root&&r.message.scope?.kind==="request").sort((a,b)=>b.message.scope!.stage-a.message.scope!.stage)[0];
          if(!row||!row.message.scope||row.message.origin===self)throw Error("No received request");
          if(!allow("local:sos",policy.sos.burst,policy.sos.refill))throw Error("SOS rate limit exceeded");
          const scope:Scope={...row.message.scope,kind:"offer"};
          const message:Envelope={id:randomUUID(),origin:self,sender:"Lab volunteer",text:"Lab assistance offer",timestamp:Date.now(),expiresAt:row.message.expiresAt,maxHops:stages[scope.stage].hops,hop:0,priority:"sos",group:GENERAL,scope};
          await signEnvelope(message,identity);if(!(await accept(message)))throw Error("Could not store offer");
        }else if(payload.action==="geo-stop"){
          const s=searches.get(payload.root);if(!s)throw Error("Unknown search");s.paused=true;saveSearches();publishSearch(s);
        }else if (payload.action === "reset") {
          await Promise.all(peer.getPeers().map(id => peer.hangUp(id)));
        } else if (payload.action === "connect" && [8787,8788,8789,8790].includes(payload.port) && payload.port !== bridgePort) {
          await peer.dial(multiaddr(`/ip4/127.0.0.1/tcp/${payload.port+1000}`), { signal: AbortSignal.timeout(8000) });
        } else if (payload.action === "disconnect" && typeof payload.peerId === "string") {
          const remote = peer.getPeers().find(id => id.toString() === payload.peerId);
          if (remote) await peer.hangUp(remote);
        } else throw new Error("Invalid lab command");
        broadcastPeerStatus();
        reply(true);
      } catch (error) { reply(false, String(error)); }
      return;
    }
    if (payload.type !== "publish" || !payload.message) {
      console.warn("Ignoring invalid bridge payload.");
      return;
    }

    const incoming = payload.message;
    const group=incoming.group??GENERAL;
    if(!validGroup(group)||!groups.has(group)){socket.send(JSON.stringify({type:"publish-rejected",id:incoming.id,reason:"Join the incident before sending"}));return;}
    const priority: Priority = incoming.priority === undefined ? "normal" : incoming.priority;
    if (!isPriority(priority)) { security.invalid++; return; }
    const limits = policy[priority];


    const message = {
      id: incoming.id ?? randomUUID(),
      sender: incoming.sender,
      text: incoming.text,
      timestamp: incoming.timestamp ?? Date.now(),
    };

    if (
      typeof message.sender !== "string" ||
      typeof message.text !== "string"
    ) {
      console.warn("Ignoring malformed message.");
      return;
    }

    if(!labMode&&priority==="sos"){socket.send(JSON.stringify({type:"publish-rejected",reason:"Use the geographic assistance request or explicit emergency fallback."}));return;}
    const maxHops = labMode?(incoming.maxHops ?? 3):2;
    const envelope: Envelope = { ...message, sender: String(message.sender).slice(0,128), origin: self, hop: 0, maxHops, priority, group, expiresAt: Date.now() + 30 * 60000 };
    if (!validEnvelope(envelope)) { security.invalid++; return; }
    await signEnvelope(envelope,identity);
    if(admission.has(envelope.id)){publishStatus(admission.get(envelope.id)!,"queued");return;}
    if(store.has(keyOf(envelope))){const existing=store.get(keyOf(envelope))!;publishStatus(existing.message,existing.sent.length?"acknowledged by at least one peer":"stored — awaiting peer acknowledgement");return;}
    if(!allow("local:"+priority,limits.burst,limits.refill)){
      const reason=enqueue(envelope);
      if(reason){security.priorityRejected[priority]++;socket.send(JSON.stringify({type:"publish-rejected",id:envelope.id,reason}));}
      broadcastMonitor();return;
    }
    if (!(await accept(envelope))) {
      const reason=enqueue(envelope);
      if(reason)socket.send(JSON.stringify({type:"publish-rejected",id:envelope.id,reason:"Message rejected: "+reason}));
    } else publishStatus(envelope,store.get(keyOf(envelope))?.sent.length?"acknowledged by at least one peer":"stored — awaiting peer acknowledgement");
  } catch (error) {
    console.error("WebSocket publish failed:", error);
  }
});
});

wss.on("listening", () => {
  console.log(
  `Browser bridge listening on ws://127.0.0.1:${bridgePort}`,
);
});

pubsub.addEventListener("message", (event) => {
  if (event.detail.type !== "signed") return;
  const raw = decoder.decode(event.detail.data.subarray());
  if (event.detail.topic === traceTopic) {
    try {
      const v = JSON.parse(raw);
      if (typeof v.id === "string" && v.id.length <= 128 && typeof v.origin === "string" && v.origin.length <= 128 &&
          ["published","received","hop-limit","send-failed","acknowledged"].includes(v.kind) &&
          Number.isInteger(v.hop) && Number.isInteger(v.maxHops) && v.hop >= 0 && v.hop <= v.maxHops && v.maxHops <= 8 &&
          (v.from === undefined || (typeof v.from === "string" && v.from.length <= 128))) {
        recordTrace({ id: v.id, origin: v.origin, observer: event.detail.from.toString(), kind: v.kind, timestamp: Date.now(), from: v.from, hop: v.hop, maxHops: v.maxHops, group:validGroup(v.group)?v.group:undefined });
      }
    } catch { /* malformed trace */ }
    return;
  }
  if (event.detail.topic === telemetryTopic) {
    try {
      const report = JSON.parse(raw);
      const id = event.detail.from.toString();
      if (id !== self && Array.isArray(report.neighbors) && report.neighbors.length <= 100 && report.neighbors.every((x: unknown) => typeof x === "string" && x.length <= 128)) {
        if (topology.size < 256 || topology.has(id)) topology.set(id, { id, neighbors: [...new Set<string>(report.neighbors)], groups:Array.isArray(report.groups)?[...new Set<string>(report.groups.filter(validGroup).slice(0,32))]:[], labPort:labMode&&labLocation(report.labPort)?report.labPort:undefined, observedAt: Date.now() });
        broadcastMonitor();
      }
    } catch { /* malformed telemetry */ }
    return;
  }
});

// Register the receiver before accepting connections.
await peer.handle(protocol, async (stream, connection) => {
  console.log(
    "Message channel opened with:",
    connection.remotePeer.toString(),
  );

  stream.addEventListener("message", (event) => {
    const message = decoder.decode(event.data.subarray());
    console.log("\nReceived message:", message);
  });

  stream.addEventListener("close", () => {
    console.log("Message channel closed.");
  });
});


const dialing = new Set<string>();
peer.addEventListener("peer:discovery", (event) => {
  const id = event.detail.id.toString();
  if (id === peer.peerId.toString() || dialing.has(id) || peer.getPeers().some(p => p.toString() === id)) return;
  if (!event.detail.multiaddrs.length || dialing.size >= 8) return;
  dialing.add(id);
  console.log("Discovered peer:", id);
  void peer.dial(event.detail.multiaddrs, { signal: AbortSignal.timeout(10000) })
    .then(() => console.log("Automatically connected:", id))
    .catch(error => console.warn("Discovery dial failed:", id, error.message))
    .finally(() => dialing.delete(id));
});

peer.addEventListener("peer:connect", (event) => {
  console.log("Connected to peer:", event.detail.toString());

  broadcastPeerStatus();
  void announceTopology();
  void flush();
});

peer.addEventListener("peer:disconnect", (event) => {
  console.log("Disconnected from peer:", event.detail.toString());

  broadcastPeerStatus();
  void announceTopology();
});


console.log("\nMESHDROP peer started");
console.log("Peer ID:", peer.peerId.toString());

for (const address of peer.getMultiaddrs()) {
  const value = address.toString();

  const fullAddress = value.includes("/p2p/")
    ? value
    : `${value}/p2p/${peer.peerId.toString()}`;

  console.log("Listening:", fullAddress);
}

if (targetAddress && !labMode) {
  try {
    const connection = await peer.dial(multiaddr(targetAddress));

    console.log(
      "Successfully connected to:",
      connection.remotePeer.toString(),
    );

    const stream = await peer.dialProtocol(
      connection.remotePeer,
      protocol,
    );

    const message =
      `Hello from MESHDROP peer ${peer.peerId.toString()}`;

    stream.addEventListener("message", (event) => {
      console.log(
        "Reply received:",
        decoder.decode(event.data.subarray()),
      );
    });

    stream.send(encoder.encode(message));
    await stream.close();

    console.log("Message sent:", message);
  } catch (error) {
    console.error("Connection or messaging failed:", error);
  }
}

process.on("SIGINT", async () => {
  clearInterval(monitorTimer);
  clearInterval(dtnTimer);
  clearInterval(admissionTimer);
  clearInterval(geoTimer);
  wss.close();
  await peer.stop();
  process.exit(0);
});
