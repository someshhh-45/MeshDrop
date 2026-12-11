import net from "node:net";
import {randomBytes} from "node:crypto";
export const MAGIC=0x4d445031;
export function frame(nonce=randomBytes(16)){if(nonce.length!==16)throw Error("Invalid nonce");const b=Buffer.alloc(20);b.writeUInt32BE(MAGIC);nonce.copy(b,4);return b;}
export function valid(b){return b.length===20&&b.readUInt32BE(0)===MAGIC;}
export function serve({host="0.0.0.0",port=0,onProbe=()=>{}}={}){
 const server=net.createServer(socket=>{
  socket.setTimeout(2000,()=>socket.destroy());socket.on("error",()=>{});
  let b=Buffer.alloc(0);socket.on("data",chunk=>{
   if(b.length+chunk.length>20){socket.destroy();return;}
   b=Buffer.concat([b,chunk]);if(b.length!==20)return;
   if(!valid(b)){socket.destroy();return;}socket.end(b);onProbe();
  });
 });server.maxConnections=32;
 return new Promise((resolve,reject)=>{server.once("error",reject);server.listen(port,host,()=>resolve(server));});
}
export function probe(host,port){return new Promise(resolve=>{
 const expected=frame();const socket=net.createConnection({host,port});let b=Buffer.alloc(0),done=false;
 function finish(ok){if(done)return;done=true;socket.destroy();resolve(ok);}
 socket.setTimeout(2000,()=>finish(false));socket.on("error",()=>finish(false));socket.on("close",()=>finish(false));
 socket.on("connect",()=>socket.write(expected));socket.on("data",chunk=>{if(b.length+chunk.length>20)return finish(false);b=Buffer.concat([b,chunk]);if(b.length===20)finish(b.equals(expected));});
});}
