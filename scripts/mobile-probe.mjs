import {serve,probe} from "./probe-protocol.mjs";
import {randomBytes} from "node:crypto";
import {createInterface} from "node:readline";
import {networkInterfaces} from "node:os";
import dgram from "node:dgram";
// Minimal DNS-SD responder/browser for the connectivity protocol, IPv4 LAN only.
const service="_meshdrop-probe._tcp.local";
const name="MeshDrop-PC-"+randomBytes(5).toString("hex");
const instance=name+"."+service, hostname=name+".local";
const ips=Object.values(networkInterfaces()).flat().filter(a=>a&&a.family==="IPv4"&&!a.internal).map(a=>a.address);
const server=await serve({onProbe:()=>console.log("Received and acknowledged Android test probe")});
const port=server.address().port;
const dns=dgram.createSocket({type:"udp4",reuseAddr:true});
const peers=new Map(),addresses=new Map();
function dn(n){return Buffer.concat([...n.split(".").filter(Boolean).map(s=>{const b=Buffer.from(s);return Buffer.concat([Buffer.from([b.length]),b]);}),Buffer.from([0])]);}
function rr(n,t,data,ttl=120){const h=Buffer.alloc(10);h.writeUInt16BE(t,0);h.writeUInt16BE(1,2);h.writeUInt32BE(ttl,4);h.writeUInt16BE(data.length,8);return Buffer.concat([dn(n),h,data]);}
function announce(ttl=120){const srv=Buffer.alloc(6);srv.writeUInt16BE(port,4);const records=[rr(service,12,dn(instance),ttl),rr(instance,33,Buffer.concat([srv,dn(hostname)]),ttl),rr(instance,16,Buffer.from([0]),ttl),...ips.map(ip=>rr(hostname,1,Buffer.from(ip.split(".").map(Number)),ttl))];const h=Buffer.alloc(12);h.writeUInt16BE(0x8400,2);h.writeUInt16BE(records.length,6);send(Buffer.concat([h,...records]));}
function send(b){dns.send(b,5353,"224.0.0.251",e=>{if(e)console.warn(e.message);});}
function query(){const h=Buffer.alloc(12);h.writeUInt16BE(1,4);send(Buffer.concat([h,dn(service),Buffer.from([0,12,0,1])]));}
function readName(b,start){let pos=start,end=-1,parts=[],count=0;while(pos<b.length&&count++<128){const len=b[pos++];if(len===0)return [parts.join("."),end<0?pos:end];if((len&192)===192){if(pos>=b.length)throw Error("pointer");const target=((len&63)<<8)|b[pos++];if(end<0)end=pos;pos=target;continue;}if(len>63||pos+len>b.length)throw Error("name");parts.push(b.toString("utf8",pos,pos+len));pos+=len;}throw Error("name");}
dns.on("message",b=>{try{if(b.length<12)return;let pos=12;const q=b.readUInt16BE(4),n=b.readUInt16BE(6)+b.readUInt16BE(8)+b.readUInt16BE(10);if(q+n>128)return;let reply=false;for(let i=0;i<q;i++){const [s,e]=readName(b,pos);pos=e+4;if([service,instance,hostname].includes(s))reply=true;}if(reply&&!(b.readUInt16BE(2)&0x8000))announce();for(let i=0;i<n;i++){const [s,e]=readName(b,pos);if(e+10>b.length)break;const type=b.readUInt16BE(e),ttl=b.readUInt32BE(e+4),len=b.readUInt16BE(e+8),d=e+10;pos=d+len;if(pos>b.length)break;if(type===1&&len===4){if(addresses.size<256||addresses.has(s))addresses.set(s,{ip:[...b.subarray(d,pos)].join("."),until:Date.now()+ttl*1000});}if(type===33&&len>=7&&s.endsWith("."+service)&&s!==instance){const [host]=readName(b,d+6);if(peers.size<64||peers.has(s))peers.set(s,{host,port:b.readUInt16BE(d+4),until:Date.now()+ttl*1000});}}}catch{/* malformed DNS */}});
dns.on("error",e=>console.error("Discovery error:",e.message));
dns.bind(5353,()=>{for(const ip of ips){try{dns.addMembership("224.0.0.251",ip);}catch(e){console.warn("Multicast interface:",e.message);}}dns.setMulticastTTL(255);announce();query();});
const timer=setInterval(()=>{announce();query();for(const [k,v] of peers)if(v.until<=Date.now())peers.delete(k);for(const [k,v] of addresses)if(v.until<=Date.now())addresses.delete(k);},5000);
console.log("Connectivity test only. TCP port:",port,"LAN addresses:",ips.join(", "));
console.log("Enter list, test, or quit. No emergency or private messages.");
const rl=createInterface({input:process.stdin,output:process.stdout});
function targets(){return [...peers].flatMap(([n,p])=>{const a=addresses.get(p.host);return a&&a.until>Date.now()&&p.until>Date.now()?[{name:n,ip:a.ip,port:p.port}]:[];});}
let busy=false;rl.on("line",async line=>{if(line.trim()==="list")console.log(targets());else if(line.trim()==="test"&&!busy){busy=true;try{const t=targets();if(!t.length)console.log("No discovered endpoints");for(const p of t.slice(0,16))console.log(p.name,await probe(p.ip,p.port)?"ACK":"FAILED");}finally{busy=false;}}else if(line.trim()==="quit")rl.close();});
rl.on("close",()=>{clearInterval(timer);announce(0);dns.close();server.close();});
