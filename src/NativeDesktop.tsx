import {useEffect,useRef,useState} from 'react';
import './App.css';
import './NativeDesktop.css';
type Request={diagnostic?:string;id:string;text:string;category:string;state:string;stage:number;radius:number;expires:number};
type Message={id:string;verifiedRole?:string;root:string;origin:string;requester:string;kind:string;text:string;category:string;acknowledged:number};
type State={self:string;role?:string;enrollmentKey:string;contacts:{id:string;peer:string}[];conversations:{id:string;peer:string;text:string;direction:string;state:string;at:number}[];location:boolean;discovered:number;peers:{id:string;lastContact:number}[];requests:Request[];messages:Message[];events:{at:number;kind:string;id?:string;peer?:string}[]};
export default function NativeDesktop(){
 const [notice,setNotice]=useState('');const [state,setState]=useState<State>();const [error,setError]=useState('');const [description,setDescription]=useState('');const [category,setCategory]=useState('Medical');const [connected,setConnected]=useState(false);const [sharing,setSharing]=useState(false);const [tab,setTab]=useState('Home');const socket=useRef<WebSocket|null>(null);
 useEffect(()=>{let stopped=false;let timer:ReturnType<typeof setTimeout>;const connect=()=>{const ws=new WebSocket('ws://127.0.0.1:8787');socket.current=ws;ws.onopen=()=>{if(!stopped)setConnected(true);};ws.onmessage=e=>{try{const data=JSON.parse(String(e.data));if(data.type==='native-state')setState(data);if(data.type==='error')setError(data.message);if(data.type==='saved')setNotice(data.message);}catch{/* invalid bridge response */}};ws.onclose=()=>{if(stopped)return;setConnected(false);setState(undefined);if(!stopped)timer=setTimeout(connect,2000);};};connect();return()=>{stopped=true;clearTimeout(timer);socket.current?.close();};},[]);
 const send=(value:object)=>{setNotice('');if(socket.current?.readyState!==WebSocket.OPEN){setError('Local service is unavailable. Start npm run native:desktop.');return;}socket.current.send(JSON.stringify(value));setError('');};
 useEffect(()=>{if(!sharing||!connected)return;const watch=navigator.geolocation.watchPosition(p=>{if(socket.current?.readyState===WebSocket.OPEN)socket.current.send(JSON.stringify({type:'location',fix:{latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy,timestamp:p.timestamp}}));},e=>{setError(e.message);if(socket.current?.readyState===WebSocket.OPEN)socket.current.send(JSON.stringify({type:'location',fix:null}));},{enableHighAccuracy:true,maximumAge:0,timeout:20000});return()=>{navigator.geolocation.clearWatch(watch);if(socket.current?.readyState===WebSocket.OPEN)socket.current.send(JSON.stringify({type:'location',fix:null}));};},[sharing,connected]);
 const closed=(root:string,requester:string)=>state?.messages.some(m=>m.root===root&&m.requester===requester&&['accepted','cancelled','resolved'].includes(m.kind));
 const nearby=state?.messages.filter(m=>m.kind==='request'&&m.requester!==state.self&&!closed(m.root,m.requester)).filter((m,i,a)=>a.findLastIndex(x=>x.root===m.root&&x.requester===m.requester)===i)??[];
 return <main className="native">
  <header><div><h1>MeshDrop</h1><p>Offline assistance</p></div><p role="status">{state?`${state.peers.length} authenticated contacts · ${state.discovered} advertised devices · ${state.location?'Location ready':'Waiting for reliable location'}`:'Waiting for native desktop service — run npm run native:desktop'}</p></header>
  <nav style={{display:'flex',gap:12,flexWrap:'wrap'}}>{['Home','Nearby','Requests','Messages','Monitor'].map(t=><button key={t} onClick={()=>{setNotice('');setTab(t);}} aria-pressed={tab===t}>{t}</button>)}</nav>
  {notice&&<p role="status">{notice}</p>}
  {error&&<p role="alert" style={{color:'#ffb5aa'}}>{error}</p>}
  {tab==='Home'&&<section><h2>Need rescue?</h2>
   <button style={{background:'#ab1937',color:'white',padding:'16px 24px',fontWeight:700,fontSize:18}} disabled={!state} onClick={()=>{
    if(!window.confirm('Queue a public flood rescue request and enable location sharing? Anyone can participate. This does not dispatch emergency services.'))return;
    if(navigator.geolocation)setSharing(true);
    send({type:'request',category:'Rescue',text:'Flood rescue needed. '+description.trim().slice(0,900)});setTab('Requests');
   }}>Flood SOS · Request rescue</button>
   <p>Optional details below can include how many people need help, the floor and a landmark. Public SOS includes your position. Leave out phone numbers and names.</p>
   <p>India emergency dialer · <a style={{color:'#8cdafa'}} href="tel:112">112</a>. MeshDrop cannot place the call for you.</p><p>Assistance announcements are public and signed. Your location is shared with participating devices for routing. Browser positioning may require network services and is not guaranteed offline GPS.</p>
   <button onClick={()=>{if(!navigator.geolocation){setError('Browser location is unsupported');return;}setSharing(!sharing);}}>{sharing?'Stop sharing location':'Enable location sharing'}</button>
   <form onSubmit={e=>{e.preventDefault();send({type:'request',text:description,category});setTab('Requests');}} style={{display:'grid',gap:16,marginTop:24}}>
    <label>Assistance category <select value={category} onChange={e=>setCategory(e.target.value)}>{['Medical','Rescue','Supplies','Other'].map(c=><option key={c}>{c}</option>)}</select></label>
    <label>Description <textarea required maxLength={1000} value={description} onChange={e=>setDescription(e.target.value)} placeholder="What help do you need?" style={{display:'block',width:'100%',minHeight:120}}/></label>
    <button disabled={!state||!description.trim()}>Request assistance</button>
   </form><p>Requests are stored locally while disconnected. MeshDrop supplements official emergency services. Use Messages for private details after exchanging a request or offer.</p></section>}
  {tab==='Nearby'&&<section><h2>Nearby requests</h2>{nearby.length===0?<p>No eligible requests received.</p>:nearby.map(m=><article key={m.id}><h3>{m.category}</h3><p>{m.text}</p><button onClick={()=>send({type:'offer',id:m.id})}>Offer assistance · {state?.role??'unverified volunteer'}</button></article>)}</section>}
  {tab==='Requests'&&<section><h2>Your requests</h2>{state?.requests.length?state.requests.slice().reverse().map(r=><article key={r.id}><h3>{r.category} · {r.state}</h3><p>{r.text}</p>
   {r.diagnostic&&!['accepted','resolved','cancelled','Expired'].includes(r.state)&&<p role="status">Last delivery attempt · {r.diagnostic}</p>}
   {!['accepted','resolved','cancelled','Expired'].includes(r.state)&&<p>{!state.location?'Waiting for location. Forwarding paused.':!state.discovered&&!state.peers.length?'No peer visible. Retrying automatically.':'Delivery depends on a connected path.'} Search limit {r.radius} m · expires {new Date(r.expires).toLocaleTimeString()}</p>}<p>{state.messages.filter(m=>m.root===r.id&&m.kind==='request').reduce((n,m)=>n+m.acknowledged,0)} stored-copy acknowledgements across search stages. This does not confirm assistance.</p>
   {!['accepted','resolved','cancelled','Expired'].includes(r.state)&&<><button onClick={()=>send({type:'close',id:r.id,outcome:'cancelled'})}>Cancel request</button>{state.messages.filter(m=>m.kind==='offer'&&m.requester===state.self&&m.root===r.id).map(m=><button key={m.id} onClick={()=>{if(window.confirm('Accept '+(m.verifiedRole??'unverified participant')+'? This stops the search but does not confirm rescue.'))send({type:'close',id:r.id,outcome:'accepted',offerId:m.id});}}>Accept {m.verifiedRole??'unverified volunteer'} {m.origin.slice(0,8)}…</button>)}</>}
   {r.state==='accepted'&&<button onClick={()=>send({type:'close',id:r.id,outcome:'resolved'})}>Mark assistance resolved</button>}
  </article>):<p>No saved requests.</p>}</section>}
  {tab==='Messages'&&<section><h2>Private messages</h2>
   <p>Verify the device fingerprint before sharing sensitive details. Message contents are encrypted. Location and routing details remain public.</p>
   <p style={{overflowWrap:'anywhere'}}>Your fingerprint · {state?.self}</p>
   {!state?.contacts.length&&<p>No active contacts. Exchange a request or offer first.</p>}
   {state?.contacts.map(c=><form key={c.peer} onSubmit={e=>{
    e.preventDefault();const input=e.currentTarget.elements.namedItem('message') as HTMLInputElement;
    if(input.value.trim())send({type:'private',id:c.id,text:input.value});
   }}><p style={{overflowWrap:'anywhere'}}>{c.peer}</p>
    <input required maxLength={1000} name="message" aria-label={'Message '+c.peer} placeholder="Private message"/><button>Send privately</button></form>)}
   {state?.conversations.slice().reverse().map(m=><article key={m.id}><h3>{m.direction} · {m.peer.slice(0,12)}</h3><p style={{overflowWrap:'anywhere'}}>{m.text}</p><small>{new Date(m.at).toLocaleString()} · {m.state}</small></article>)}
  </section>}
  {tab==='Monitor'&&<section><h2>Device monitoring</h2>
   <details><summary>Responder enrollment · {state?.role??'unverified'}</summary>
   <p>Share this public key only with your deployment issuer.</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{state?.enrollmentKey}</pre>
   <form onSubmit={e=>{e.preventDefault();const input=e.currentTarget.elements.namedItem('credential') as HTMLTextAreaElement;send({type:'enroll',credential:input.value});}}>
    <textarea required maxLength={8192} name="credential" aria-label="Signed credential JSON"/><button>Verify and save credential</button>
   </form></details><p>Observed contacts only. Missing contacts do not prove a network partition; advertised devices are not necessarily reachable.</p><h3>Authenticated contacts</h3>{state?.peers.map(p=><p key={p.id}>{p.id.slice(0,20)}… · last exchange {new Date(p.lastContact).toLocaleTimeString()}</p>)}<h3>Local events</h3>{state?.events.map((e,i)=><p key={i}>{new Date(e.at).toLocaleTimeString()} · {e.kind}{e.peer?` · ${e.peer.slice(0,12)}…`:''}</p>)}</section>}
 </main>;
}
