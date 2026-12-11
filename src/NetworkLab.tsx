import { useEffect, useRef, useState } from "react";
const ports = [8787,8788,8789,8790];
const labels = ["A","B","C","D"];
type Node = { id: string; neighbors: string[]; ready: boolean; security?: { rateLimited: number; invalid: number }; dtn?: { stored: number; relayable: number; sentLinks: number; pendingLinks?: number } };
type Reply = { resolve: () => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };
const patterns: Record<string, number[][]> = { Linear:[[0,1],[1,2],[2,3]], Star:[[0,1],[0,2],[0,3]], Mesh:[[0,1],[0,2],[0,3],[1,2],[1,3],[2,3]] };
export default function NetworkLab() {
 const [nodes,setNodes]=useState<Record<number,Node>>({});
 const [mode,setMode]=useState("Linear");
 const [hops,setHops]=useState(1);
 const [priority,setPriority]=useState("normal");
 const [group,setGroup]=useState("general");
 const [geoRoot,setGeoRoot]=useState("");
 const geoRef=useRef("");
 const [geoStage,setGeoStage]=useState(0);
 const [geoPaused,setGeoPaused]=useState(false);
 const [geoSeen,setGeoSeen]=useState<Record<number,number>>({});
 const [busy,setBusy]=useState(false);
 const [note,setNote]=useState("Start four lab peers to enable controls.");
 const [run,setRun]=useState("");
 const [received,setReceived]=useState<Record<number,number>>({});
 const [pair,setPair]=useState("0,1");
 const sockets=useRef(new Map<number,WebSocket>());
 const replies=useRef(new Map<string,Reply>());
 const runRef=useRef("");
 useEffect(()=>{
  let stopped=false;
  const timers: ReturnType<typeof setTimeout>[]=[];
  function open(port:number){
   if(stopped)return;
   const ws=new WebSocket(`ws://127.0.0.1:${port}`);
   sockets.current.set(port,ws);
   ws.onmessage=e=>{
    try {
     const v=JSON.parse(e.data);
     if(v.type==="geo-search"&&v.root===geoRef.current){setGeoStage(v.stage);setGeoPaused(v.paused);}
     if(v.type==="message"&&v.message?.scope?.root===geoRef.current&&v.message.scope.kind==="request")setGeoSeen(old=>({...old,[port]:Math.max(old[port]??-1,v.message.scope.stage)}));
     if(v.type==="status")setNodes(old=>({...old,[port]:{id:v.peerId,neighbors:v.peers??[],ready:v.labMode===true}}));
     if(v.type==="peer-status")setNodes(old=>old[port]?({...old,[port]:{...old[port],neighbors:v.peers??[]}}):old);
     if(v.type==="monitor"&&v.dtn)setNodes(old=>old[port]?({...old,[port]:{...old[port],dtn:v.dtn,security:v.security}}):old);
     if(v.type==="publish-rejected"&&v.id===runRef.current)setNote(v.reason);
     if(v.type==="admission-status"&&v.id===runRef.current)setNote("Test message: "+v.state);
     if(v.type==="lab-result"){const q=replies.current.get(v.requestId);if(q){clearTimeout(q.timer);replies.current.delete(v.requestId);if(v.ok)q.resolve();else q.reject(new Error(v.error));}}
     if(v.type==="message"&&runRef.current&&v.message?.id===runRef.current&&Number.isInteger(v.message.hop))setReceived(old=>({...old,[port]:v.message.hop}));
    }catch{/* invalid data */}
   };
   ws.onclose=()=>{if(stopped)return;setNodes(old=>{const next={...old};delete next[port];return next;});timers.push(setTimeout(()=>open(port),1500));};
  }
  ports.forEach(open);
  const pending=replies.current;const current=sockets.current;
  return()=>{stopped=true;timers.forEach(clearTimeout);current.forEach(ws=>ws.close());current.clear();pending.forEach(q=>{clearTimeout(q.timer);q.reject(new Error("Lab closed"));});pending.clear();};
 },[]);
 const ready=ports.every(p=>nodes[p]?.ready);
 function command(port:number,action:string,extra:Record<string,unknown>={}){
  return new Promise<void>((resolve,reject)=>{
   const ws=sockets.current.get(port);
   if(!ws||ws.readyState!==WebSocket.OPEN||!nodes[port]?.ready){reject(new Error("Lab peer unavailable"));return;}
   const requestId=crypto.randomUUID();
   const timer=setTimeout(()=>{replies.current.delete(requestId);reject(new Error("Command timed out"));},10000);
   replies.current.set(requestId,{resolve,reject,timer});
   ws.send(JSON.stringify({type:"lab-command",requestId,action,...extra}));
  });
 }
 async function apply(){
  setBusy(true);setNote("Changing actual connections…");setRun("");runRef.current="";setReceived({});
  try{await Promise.all(ports.map(p=>command(p,"reset")));for(const [a,b] of patterns[mode])await command(ports[a],"connect",{port:ports[b]});setNote("Commands completed. Verify the reported links below before testing.");}catch(e){setNote(String(e));}finally{setBusy(false);}
 }
 async function toggle(connect:boolean){
  const [a,b]=pair.split(",").map(Number);setBusy(true);
  try{await command(ports[a],connect?"connect":"disconnect",connect?{port:ports[b]}:{peerId:nodes[ports[b]].id});setNote("Link command completed.");}catch(e){setNote(String(e));}finally{setBusy(false);}
 }
 function send(){
  const ws=sockets.current.get(8787);if(!ws||ws.readyState!==WebSocket.OPEN||!ready)return;
  const id=crypto.randomUUID();runRef.current=id;setRun(id);setReceived({});
  ws.send(JSON.stringify({type:"publish",message:{id,sender:"Lab A",text:`Hop test: ${hops}`,timestamp:Date.now(),maxHops:hops,priority,group}}));
  setNote("Test submitted. Reception updates come from each peer's actual message event.");
 }
 async function startGeo(){const root=crypto.randomUUID();geoRef.current=root;setGeoRoot(root);setGeoSeen({});setGeoStage(0);setGeoPaused(false);try{await command(8787,"geo-start",{root});setNote("Geographic search started");}catch(e){setNote(String(e));}}
 async function geoAction(port:number,action:string){try{await command(port,action,{root:geoRoot});}catch(e){setNote(String(e));}}
 const links=ports.flatMap((p,i)=>ports.slice(i+1).filter(q=>nodes[p]?.neighbors.includes(nodes[q]?.id)&&nodes[q]?.neighbors.includes(nodes[p]?.id)).map(q=>[p,q]));
 return <section className="monitor-card lab-card"><h3>Network testing lab</h3><p>Local isolated test peers · real libp2p connections · no mDNS in lab mode.</p><div className="lab-controls"><label>Topology <select value={mode} onChange={e=>setMode(e.target.value)}>{Object.keys(patterns).map(x=><option key={x}>{x}</option>)}</select></label><button disabled={!ready||busy} onClick={()=>void apply()}>Apply topology</button><label>Link <select value={pair} onChange={e=>setPair(e.target.value)}>{ports.flatMap((_,i)=>ports.slice(i+1).map((__,j)=><option key={i+","+(i+j+1)} value={i+","+(i+j+1)}>{labels[i]} – {labels[i+j+1]}</option>))}</select></label><button disabled={!ready||busy} onClick={()=>void toggle(true)}>Connect</button><button disabled={!ready||busy} onClick={()=>void toggle(false)}>Disconnect</button><label>Max hops <select value={hops} onChange={e=>setHops(Number(e.target.value))}>{[1,2,3].map(x=><option key={x}>{x}</option>)}</select></label><label>Incident <input value={group} onChange={e=>setGroup(e.target.value)} placeholder="general"/></label><label>Priority <select value={priority} onChange={e=>setPriority(e.target.value)}>{["normal","important","sos"].map(x=><option key={x}>{x}</option>)}</select></label><button disabled={!ready||busy} onClick={send}>Send test from A</button></div><p>{note}</p><section className="monitor-card"><h3>Geographic expansion lab (simulated)</h3><p>A: 0 km · B: 0.3 km · C: 0.8 km · D: 1.2 km, excluded region B. Linear topology recommended.</p><button disabled={!ready||busy} onClick={()=>void startGeo()}>Start geographic SOS</button> <button disabled={!geoRoot||geoPaused} onClick={()=>void geoAction(8787,"geo-stop")}>Stop expansion</button><p>Stage {geoStage+1} · radius {[0.5,1,2,4][geoStage]} km · {geoPaused?"Paused":"No offer yet"}</p>{ports.map((port,i)=><div key={port}>{labels[i]}: {geoSeen[port]===undefined?"Not observed":"Received stage "+(geoSeen[port]+1)} {i!==0&&<button disabled={geoSeen[port]===undefined||geoPaused} onClick={()=>void geoAction(port,"geo-offer")}>Offer help</button>}</div>)}</section><div className="lab-nodes">{ports.map((p,i)=><div key={p}><strong>Peer {labels[i]}</strong><p>{nodes[p]?.ready?"Lab ready":nodes[p]?"Normal mode":"Offline"}</p><p>{nodes[p]?.neighbors.length??0} connections</p><p>ID: {nodes[p]?.id.slice(-8)??"—"}</p><p>Stored: {nodes[p]?.dtn?.stored??0} · ACKs: {nodes[p]?.dtn?.sentLinks??0}</p><p>Rejected (rate): {nodes[p]?.security?.rateLimited??0}</p><p>Pending links: {nodes[p]?.dtn?.pendingLinks??0}</p><p>{run?(received[p]!==undefined?`Observed at hop ${received[p]}`:"Not observed yet"):"No test"}</p><a className="view-link" href={`/peer?bridge=${p}`} target="_blank" rel="noreferrer">Open chat ↗</a></div>)}</div><p>Mutually reported links: {links.map(([p,q])=>labels[ports.indexOf(p)]+"–"+labels[ports.indexOf(q)]).join(", ")||"None"}</p><p>Only joined incident members emit chat observations; non-members may still relay and acknowledge storage. Missing observation is not proof of non-delivery. Verify with peer chat and the trace below. Lab controls affect only the four local lab instances.</p></section>;
}
