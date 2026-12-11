
import { eligible, labLocation, nextStage, stages, validScope, type Scope } from "./geo";
import { createLibp2p } from "libp2p";
import { generateKeyPair, privateKeyFromProtobuf, privateKeyToProtobuf, publicKeyFromProtobuf, publicKeyToProtobuf } from "@libp2p/crypto/keys";
import { mdns } from "@libp2p/mdns";
import { gossipsub } from "@libp2p/gossipsub";
import { WebSocketServer, WebSocket } from "ws";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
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
const traceTopic = "meshdrop/trace/1.0.0";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const directory = join(".meshdrop", labMode ? "lab" : "peer", String(labPort));
mkdirSync(directory, { recursive: true, mode: 0o700 });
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
  verifyClient: ({ origin }) => !origin || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin),
});


type Priority = "normal" | "important" | "sos";
const policy = { normal: { burst: 10, refill: 10, remote: 20, storage: 350, rank: 0 }, important: { burst: 5, refill: 5, remote: 10, storage: 100, rank: 1 }, sos: { burst: 3, refill: 3, remote: 6, storage: 50, rank: 2 } } as const;
function isPriority(value: unknown): value is Priority { return value === "normal" || value === "important" || value === "sos"; }
const GENERAL = "general";
function validGroup(v:unknown):v is string{return typeof v==="string"&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(v);}
const groups=new Set<string>([GENERAL]);
const groupFile=join(directory,"incidents.json");
try{const rows=JSON.parse(readFileSync(groupFile,"utf8"));if(!Array.isArray(rows))throw Error("Invalid incidents");for(const id of rows.slice(0,32))if(validGroup(id))groups.add(id);}catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
function saveGroups(){writeFileSync(groupFile+".tmp",JSON.stringify([...groups]),{mode:0o600});renameSync(groupFile+".tmp",groupFile);}
function sendGroups(){for(const client of wss.clients)if(client.readyState===WebSocket.OPEN)client.send(JSON.stringify({type:"groups",groups:[...groups]}));}
type ChatMessage = { id: string; sender: string; text: string; timestamp: number; maxHops?: number; priority?: Priority; group?: string; scope?: Scope };
type Envelope = ChatMessage & { origin: string; hop: number; maxHops: number; expiresAt: number; priority: Priority; group: string; publicKey?: string; signature?: string };
const history = new Map<string, ChatMessage>();
function deliverToBrowsers(message: ChatMessage) {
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
const buckets = new Map<string, { tokens: number; time: number }>();
function allow(key: string, capacity: number, perMinute: number, countRejection = true) {
  const now = Date.now();
  if (buckets.size >= 2048 && !buckets.has(key)) {
    for (const [k,v] of buckets) if (now-v.time>120000) buckets.delete(k);
    if (buckets.size >= 2048) { if(countRejection) security.rateLimited++; return false; }
  }
  const old = buckets.get(key);
  const tokens = old ? Math.min(capacity, old.tokens+(now-old.time)*perMinute/60000) : capacity;
  buckets.set(key,{tokens: tokens>=1 ? tokens-1 : tokens,time:now});
  if (tokens<1) { if(countRejection) security.rateLimited++; return false; }
  return true;
}
function signedBytes(m: Envelope) {
  return encoder.encode(JSON.stringify(["meshdrop-v6",m.id,m.origin,m.sender,m.text,m.timestamp,m.expiresAt,m.maxHops,m.priority,m.group,m.scope??null]));
}
async function signEnvelope(m: Envelope) {
  m.publicKey = Buffer.from(publicKeyToProtobuf(identity.publicKey)).toString("base64");
  m.signature = Buffer.from(await identity.sign(signedBytes(m))).toString("base64");
}
async function verifyEnvelope(m: Envelope) {
  try {
    if (typeof m.publicKey !== "string" || m.publicKey.length>128 || typeof m.signature !== "string" || m.signature.length>128) return false;
    const key = publicKeyFromProtobuf(Buffer.from(m.publicKey,"base64"));
    if (key.type !== "Ed25519") return false;
    // Ed25519 peer IDs inline the protobuf public key in an identity multihash.
    const protobuf = publicKeyToProtobuf(key);
    const hash = Uint8Array.from([0,protobuf.length,...protobuf]);
    if (base58(hash) !== m.origin) return false;
    return await key.verify(signedBytes(m),Buffer.from(m.signature,"base64"));
  } catch { return false; }
}
function base58(bytes: Uint8Array) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n=0n; for(const byte of bytes) n=(n<<8n)+BigInt(byte);
  let out=""; while(n>0n){out=alphabet[Number(n%58n)]+out;n/=58n;}
  for(const byte of bytes){if(byte!==0)break;out="1"+out;}
  return out;
}

function updateTopology() {
  topology.set(self, { id: self, neighbors: peer.getPeers().map(p => p.toString()), groups:[...groups], labPort:labMode?labPort:undefined, observedAt: Date.now() });
  for (const [id, row] of topology) if (Date.now() - row.observedAt > 20000) topology.delete(id);
}
function locationForPeer(id:string){const row=topology.get(id);return labMode&&row&&Date.now()-row.observedAt<=20000&&row.labPort!==undefined?labLocation(row.labPort):undefined;}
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
  writeFileSync(file + ".tmp", JSON.stringify([...store.values()]), { mode: 0o600 });
  renameSync(file + ".tmp", file);
}
function prune() {
  let changed = false;
  for (const [key,row] of store) if (row.message.expiresAt <= Date.now()) {
    store.delete(key); expiredCount++; changed = true;
  }
  if (changed) persist();
}
try {
  const rows = JSON.parse(readFileSync(file, "utf8"));
  if (!Array.isArray(rows)) throw new Error("Invalid message store");
  for (const row of rows.slice(0,500)) {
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
// A separate, bounded admission queue; entries have not entered the mesh yet.
const admission = new Map<string, Envelope>();
const admissionFile = join(directory,"geo-urgent-queue.json");
const admissionLimits = { important: 20, sos: 10 } as const;
const outcomes = new Map<string, { id: string; priority: Priority; state: string; at: number; text?: string }>();
let queueExpired = 0;
function saveAdmission() {
  writeFileSync(admissionFile+".tmp",JSON.stringify([...admission.values()]),{mode:0o600});
  renameSync(admissionFile+".tmp",admissionFile);
}
function publishStatus(message: Envelope, state: string) {
  const row = {id:message.id,priority:message.priority,group:message.group,state,at:Date.now(),text:message.text};
  outcomes.set(message.id,row);
  if(outcomes.size>100)outcomes.delete(outcomes.keys().next().value!);
  for(const client of wss.clients)if(client.readyState===WebSocket.OPEN)client.send(JSON.stringify({type:"admission-status",...row}));
}
try {
  const rows = JSON.parse(readFileSync(admissionFile,"utf8"));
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
type Search = { root:string; text:string; started:number; stage:number; paused:boolean };
const searches=new Map<string,Search>();
function publishSearch(s:Search){for(const client of wss.clients)if(client.readyState===WebSocket.OPEN)client.send(JSON.stringify({type:"geo-search",...s}));}
async function sendStage(s:Search, stage:number){
  const center=labLocation(labPort);
  if(!labMode||!center||s.paused)return false;
  const scope:Scope={root:s.root,center,stage,kind:"request",requester:self};
  const message:Envelope={id:s.root+"-"+stage,origin:self,sender:"Lab help request",text:s.text,timestamp:s.started,expiresAt:s.started+30*60000,maxHops:stages[stage].hops,hop:0,priority:"sos",group:GENERAL,scope};
  await signEnvelope(message);
  if(!(await accept(message)))return false;
  s.stage=stage;publishSearch(s);return true;
}
let expanding=false;
async function expandSearches(){
  if(expanding)return;
  expanding=true;
  try{for(const s of searches.values()){
    if(Date.now()-s.started>=30*60000){searches.delete(s.root);continue;}
    const next=nextStage(s.stage,Date.now()-s.started,s.paused);
    if(next!==undefined)await sendStage(s,next);
  }}catch(error){console.error("Geographic expansion failed",error);}finally{expanding=false;}
}
const geoTimer=setInterval(()=>void expandSearches(),1000);
function validEnvelope(v: any): v is Envelope {
  return v && (v.scope===undefined || (validScope(v.scope)&&v.maxHops===stages[v.scope.stage].hops&&(v.scope.kind!=="request"||v.origin===v.scope.requester))) && validGroup(v.group) && isPriority(v.priority) && typeof v.id === "string" && v.id.length <= 128 &&
    typeof v.origin === "string" && v.origin.length <= 128 &&
    typeof v.sender === "string" && v.sender.length <= 128 &&
    typeof v.text === "string" && v.text.length > 0 && v.text.length <= 4096 &&
    Number.isFinite(v.timestamp) && Number.isFinite(v.expiresAt) &&
    v.expiresAt > Date.now() && v.expiresAt <= Date.now() + 31 * 60000 &&
    Number.isInteger(v.maxHops) && v.maxHops >= 1 && v.maxHops <= 8 &&
    Number.isInteger(v.hop) && v.hop >= 0 && v.hop <= v.maxHops;
}
async function forward(message: Envelope, previous?: string) {
  if(message.scope&&(!labMode||!eligible(message.scope,labLocation(labPort))))return;
  if (message.hop >= message.maxHops || message.expiresAt <= Date.now()) return;
  const row = store.get(keyOf(message));
  if (!row) return;
  const next = { ...message, hop: message.hop + 1 };
  await Promise.allSettled(peer.getPeers().filter(p => p.toString() !== previous && p.toString() !== message.origin && !row.sent.includes(p.toString())).map(async target => {
    const id = target.toString();
    if(message.scope&&!eligible(message.scope,locationForPeer(id)))return;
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
          error ? reject(error) : resolve();
        };
        const onClose = () => finish(new Error("Stream closed before ACK"));
        const onMessage = (event: any) => {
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
  if (!validEnvelope(message) || (message.scope&&(!labMode||!eligible(message.scope,labLocation(labPort))))) { security.invalid++; return false; }
  if (!(await verifyEnvelope(message))) { security.invalid++; return false; }
  prune();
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
  security.verified++;
  if(message.scope?.kind==="offer"&&message.scope.requester===self){const search=searches.get(message.scope.root);if(search&&message.origin!==self){search.paused=true;publishSearch(search);}}
  deliverToBrowsers(message);
  observe(message.id, message.origin, previous ? "received" : "published", previous, message.hop, message.maxHops);
  if (message.hop === message.maxHops) observe(message.id, message.origin, "hop-limit", previous, message.hop, message.maxHops);
  else void forward(message, previous);
  return true;
}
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
  for(const row of outcomes.values())socket.send(JSON.stringify({type:"admission-status",...row}));
  for (const message of history.values()) {
    if(!groups.has(message.group??GENERAL))continue;
    socket.send(JSON.stringify({ type: "message", message }));
  }

socket.on("message", async (raw) => {
  try {
    const payload = JSON.parse(raw.toString());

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
          const row=[...store.values()].filter(r=>r.message.scope?.root===payload.root&&r.message.scope.kind==="request").sort((a,b)=>b.message.scope!.stage-a.message.scope!.stage)[0];
          if(!row||!row.message.scope||row.message.origin===self)throw Error("No received request");
          if(!allow("local:sos",policy.sos.burst,policy.sos.refill))throw Error("SOS rate limit exceeded");
          const scope:Scope={...row.message.scope,kind:"offer"};
          const message:Envelope={id:randomUUID(),origin:self,sender:"Lab volunteer",text:"Lab assistance offer",timestamp:Date.now(),expiresAt:row.message.expiresAt,maxHops:stages[scope.stage].hops,hop:0,priority:"sos",group:GENERAL,scope};
          await signEnvelope(message);if(!(await accept(message)))throw Error("Could not store offer");
        }else if(payload.action==="geo-stop"){
          const s=searches.get(payload.root);if(!s)throw Error("Unknown search");s.paused=true;publishSearch(s);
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

    const maxHops = incoming.maxHops ?? 3;
    const envelope: Envelope = { ...message, sender: String(message.sender).slice(0,128), origin: self, hop: 0, maxHops, priority, group, expiresAt: Date.now() + 30 * 60000 };
    if (!validEnvelope(envelope)) { security.invalid++; return; }
    await signEnvelope(envelope);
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
