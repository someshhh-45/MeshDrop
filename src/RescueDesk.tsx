import {watchLocation} from './watchLocation';
import {useEffect,useRef,useState} from 'react';
import './RescueDesk.css';

type Incident={
 id:string;root:string;requester:string;local:boolean;category:string;text:string;
 created:number;expires:number;latitude:number;longitude:number;accuracy:number;at:number;
 region:string;distance:number|null;status:string;copies:number;
 offers:{peer:string;role?:string;accepted:boolean}[];
};
type Board={at:number;ready:boolean;self:string;role?:string;devices:number;
 contacts:{peer:string;at:number}[];cases:Incident[]};
const labels:Record<string,string>={open:'Needs help',offered:'Offer received',accepted:'Help accepted',resolved:'Resolved',cancelled:'Cancelled'};
const time=(t:number)=>new Date(t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'});
const closed=(c:Incident)=>['resolved','cancelled'].includes(c.status);
const gps=(c:Incident)=>c.latitude.toFixed(5)+', '+c.longitude.toFixed(5);
const key=(c:Incident)=>c.requester+':'+c.root;
const short=(peer:string)=>peer.slice(0,10);
const bucket=(c:Incident)=>closed(c)?'Closed':labels[c.status];

function Plot({cases,focus,choose}:{cases:Incident[];focus:Incident;choose:(id:string)=>void}){
 const points=cases.map(c=>({c,x:(c.longitude-focus.longitude)*111195*Math.cos(focus.latitude*Math.PI/180),y:(c.latitude-focus.latitude)*111195}));
 const extent=points.reduce((m,p)=>Math.max(m,Math.abs(p.x),Math.abs(p.y)),100);
 const step=Math.ceil(extent/100)*50;
 return <div className="plot">
  <small>N ↑</small><span>{step} m per grid square</span>
  {points.map(({x,y,c},i)=><button key={key(c)} title={c.category+' · '+gps(c)} aria-label={'Locate request '+(i+1)}
   className={c===focus?'pin chosen':'pin'} style={{left:(50+20*x/step)+'%',top:(50-20*y/step)+'%'}}
   onClick={()=>choose(key(c))}>{i+1}</button>)}
 </div>;
}

export default function RescueDesk(){
 const [board,setBoard]=useState<Board>();
 const [connected,setConnected]=useState(false);
 const [notice,setNotice]=useState('');
 const [selected,select]=useState('');
 const [filter,setFilter]=useState('Active');
 const [query,setQuery]=useState('');
 const [sharing,share]=useState(false);
 const socket=useRef<WebSocket|null>(null);
 useEffect(()=>{
  const ws=new WebSocket('ws://127.0.0.1:8787/desk');
  socket.current=ws;
  ws.onmessage=e=>{
   if(socket.current!==ws)return;
   const data=JSON.parse(e.data);
   if(data.type==='locked')setConnected(true);
   if(data.type==='desk')setBoard(data);
   if(data.type==='error'||data.type==='saved')setNotice(data.message);
  };
  ws.onclose=()=>{if(socket.current===ws){setConnected(false);setBoard(undefined);share(false);setNotice('Connection lost. Start the desktop service and reload.');}};
  return()=>{socket.current=null;ws.close();};
 },[]);
 const send=(v:object)=>{if(socket.current?.readyState===WebSocket.OPEN)socket.current.send(JSON.stringify(v));};
 useEffect(()=>{
  if(!sharing)return;
  return watchLocation(send,setNotice);
 },[sharing]);
 const cases=board?.cases??[];
 const counts=['Active','Needs help','Offer received','Help accepted','Closed'].map(name=>({name,count:cases.filter(c=>name==='Active'?!closed(c):bucket(c)===name).length}));
 const visible=cases.filter(c=>(filter==='Active'?!closed(c):bucket(c)===filter)&&[c.text,c.category,c.region,c.requester,...c.offers.map(o=>o.peer)].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 const focus=visible.find(c=>key(c)===selected)??visible[0];
 return <main className="desk">
  <header><div><b>MeshDrop</b><span>Rescue desk</span></div><a href="/">Participant view ↗</a></header>
  {notice&&<p role="status">{notice} <button onClick={()=>setNotice('')}>Dismiss</button></p>}
  {!board?<form className="gate" onSubmit={e=>{
   e.preventDefault();setNotice('');send({type:'unlock',code:new FormData(e.currentTarget).get('code')});e.currentTarget.reset();
  }}><small>LOCAL ACCESS</small><h1>Coordinator sign-in</h1>
   <p>Enter the eight-digit code printed by <code>npm run native:desktop</code> on this laptop. It changes when you restart the service.</p>
   <label>Rescue desk code<input name="code" type="password" autoComplete="off" inputMode="numeric" pattern="[0-9]{8}" required maxLength={8}/></label>
   <button className="primary" disabled={!connected}>{connected?'Open rescue desk':'Waiting for desktop service…'}</button>
  </form>:<>
   <div className="headline"><div><small>LOCAL NETWORK · {time(board.at)}</small><h1>Rescue operations</h1>
    <p>{board.ready?'Location ready':'Waiting for location'} · {board.devices} advertised · {board.contacts.length} recent contacts</p></div>
    <div><button className="primary" onClick={()=>{if(!navigator.geolocation){setNotice("Location unavailable on this browser.");return;}if(sharing||window.confirm('Share this laptop’s position with participating devices for geographic routing?'))share(!sharing);}}>{sharing?'Stop sharing':'Share location'}</button>
    <button onClick={()=>window.location.reload()}>Lock</button></div></div>
   <nav>{counts.map(({name,count})=><button key={name} aria-pressed={name===filter} onClick={()=>setFilter(name)}>{name}<strong>{count}</strong></button>)}</nav>
   <div className="columns"><section><h2>Request queue</h2>
    <input aria-label="Search cases" type="search" placeholder="Search area, need or device" value={query} onChange={e=>setQuery(e.target.value)}/>
    <div className="queue">{visible.map((c,i)=><button key={key(c)} aria-pressed={focus===c} onClick={()=>select(key(c))}>
     <small>{i+1} · {c.category} · {time(c.created)}</small><strong>{c.text}</strong>
     <span>{c.region} · {labels[c.status]}</span>
    </button>)}</div>
    {!visible.length&&<p>{cases.length?'No matching reports.':'No reports received. Check that the laptop and phones have location enabled and share a reachable network.'}</p>}
   </section>
   <section>{focus?<><small>{labels[focus.status].toUpperCase()} · {focus.category}</small><h2>{focus.text}</h2>
    <p>Requester {focus.local?'· This laptop':short(focus.requester)} · expires {time(focus.expires)}</p>
    <h3>Reported location · {focus.region}</h3>
    <strong>{gps(focus)} · ±{Math.ceil(focus.accuracy)} m</strong>
    <p>Initial fix at {time(focus.at)}{focus.distance!==null?' · about '+focus.distance+' m from laptop':''}</p>
    <Plot cases={visible} focus={focus} choose={select}/>
    <p>North up · centered on the selected report. Overlapping pins can be selected from the queue. No live tracking or route guidance.</p>
   </>:<><h2>Reported locations</h2><p>Incoming reports appear here with the original GPS fix, accuracy and time. The desk only sees requests received by this laptop.</p></>}</section>
   <section><h2>Response activity</h2>
    {focus&&<>
     <p>{focus.copies} devices acknowledged a copy forwarded by this laptop.</p>
     {focus.offers.map(o=><article key={o.peer}><small>{o.accepted?'ACCEPTED':'OFFER'} · {o.role??'Unverified volunteer'}</small>
      <p>{short(o.peer)} → {short(focus.requester)}</p></article>)}
     {!focus.offers.length&&<p>No matching offer observed.</p>}
     {!closed(focus)&&focus.status!=='accepted'&&!focus.local&&!focus.offers.some(o=>o.peer===board.self)&&
      <button className="primary" disabled={!board.ready} onClick={()=>{if(window.confirm('Send an offer from this laptop as '+(board.role??'an unverified volunteer')+'?'))send({type:'offer',id:focus.id});}}>Offer help</button>}
    </>}
    <h3>Recent direct contacts</h3>
    {board.contacts.map(c=><p key={c.peer}>{short(c.peer)} · {time(c.at)}</p>)}
    {!board.contacts.length&&<p>No recent authenticated exchange.</p>}
    <p>Device IDs identify signing keys. Contacts do not establish who is talking privately. Only the requester can accept or close a request.</p>
   </section></div></>}
 </main>;
}
