
import { useEffect, useState } from "react";
import {
  bridgePort,
  bridgeCommand,
  publishLocalMessage,
  subscribeToMessages,
  subscribeToAdmission,
  subscribeToGroups,
  changeGroup,
  type AdmissionStatus,
  subscribeToNetworkStatus,
  subscribeToPeerCount,
  type MeshMessage,
  type NetworkStatus,
} from "./mesh";
import "./App.css";
import Admin from "./Admin";

const DEVICE_NAME = `Peer-${Math.random().toString(36).slice(2, 6)}`;

function statusLabel(status: NetworkStatus) {
  switch (status) {
    case "connected":
      return "Bridge connected";
    case "connecting":
      return "Connecting...";
    default:
      return "Bridge offline";
  }
}

export default function App() {
  return window.location.pathname === "/admin" ? <Admin /> : <PeerView />;
}

function PeerView() {
  const [messages, setMessages] = useState<MeshMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [locationEnabled,setLocationEnabled]=useState(false);
  const [locationStatus,setLocationStatus]=useState("Location disabled");
  const [search,setSearch]=useState<{root:string;stage:number;paused:boolean}|null>(null);
  useEffect(()=>{const loc=(e:Event)=>setLocationStatus(String((e as CustomEvent).detail.reason));const geo=(e:Event)=>setSearch((e as CustomEvent).detail);window.addEventListener("meshdrop-location-status",loc);window.addEventListener("meshdrop-geo-search",geo);return()=>{window.removeEventListener("meshdrop-location-status",loc);window.removeEventListener("meshdrop-geo-search",geo);};},[]);
  useEffect(()=>{if(!locationEnabled)return;if(!navigator.geolocation){setLocationStatus("Geolocation unsupported");return;}const id=navigator.geolocation.watchPosition(p=>{if(!bridgeCommand({type:"location-update",fix:{latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy,timestamp:p.timestamp}}))setLocationStatus("Bridge offline");},e=>{setLocationStatus(e.message);if(e.code===1)bridgeCommand({type:"location-clear"});},{enableHighAccuracy:true,maximumAge:10000,timeout:20000});return()=>{navigator.geolocation.clearWatch(id);bridgeCommand({type:"location-clear"});};},[locationEnabled]);
  const [groups,setGroups]=useState(["general"]);
  const [activeGroup,setActiveGroup]=useState("general");
  const [groupInput,setGroupInput]=useState("");
  useEffect(()=>subscribeToGroups(next=>{setGroups(next);setActiveGroup(old=>next.includes(old)?old:"general");}),[]);
  const visible=messages.filter(m=>(m.group??"general")===activeGroup&&groups.includes(activeGroup));
  const [admission,setAdmission]=useState<AdmissionStatus[]>([]);
  useEffect(()=>subscribeToAdmission(setAdmission),[]);
  const [rejection, setRejection] = useState("");
  useEffect(()=>{const handler=(e:Event)=>setRejection(String((e as CustomEvent).detail)); window.addEventListener("meshdrop-rejected",handler);return()=>window.removeEventListener("meshdrop-rejected",handler);},[]);
  const [maxHops, setMaxHops] = useState(3);
  const [networkStatus, setNetworkStatus] =
    useState<NetworkStatus>("disconnected");
  const [peerCount, setPeerCount] = useState(0);

  useEffect(() => {
    const unsubscribeMessages = subscribeToMessages((message) => {
      setMessages((previous) => {
        if (previous.some((item) => item.id === message.id)) {
          return previous;
        }

        return [...previous, message];
      });
    });

    const unsubscribeStatus =
      subscribeToNetworkStatus(setNetworkStatus);

    const unsubscribePeerCount =
      subscribeToPeerCount(setPeerCount);

    return () => {
      unsubscribeMessages();
      unsubscribeStatus();
      unsubscribePeerCount();
    };
  }, []);

  function sendMessage(priority: "normal" | "important" | "sos" = "normal") {
    setRejection("");
    const text = draft.trim();

    if (!text) return;

    publishLocalMessage(
      DEVICE_NAME,
      text,
      maxHops,
      priority,
      activeGroup,
    );

    setDraft("");
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">M</div>
          <div>
            <h1>MESHDROP</h1>
            <p>Peer workspace · Disaster-resilient messaging</p>
          </div>
        </div>

        <div
          className="network-pill"
          title="Browser-to-bridge connection status"
        >
          <span className={`status-dot ${networkStatus}`} />
          {statusLabel(networkStatus)}
        </div>
      </header>

      <section className="workspace">
        <aside className="sidebar">
          <p className="eyebrow">YOUR DEVICE</p>

          <div className="device-card">
            <div className="avatar">M</div>
            <div>
              <strong>{DEVICE_NAME}</strong>
              <p>Bridge port: {bridgePort}</p>
            </div>
          </div>

          <p className="eyebrow section-label">GEOGRAPHIC ASSISTANCE</p>
          <button type="button" onClick={()=>{setLocationEnabled(!locationEnabled);if(locationEnabled)setLocationStatus("Location disabled");}}>{locationEnabled?"Stop sharing location":"Enable location"}</button>
          <p>{locationStatus}</p><p>Coordinates are shared with connected peers over encrypted links when requested; device reports are not independently verified.</p>
          <button type="button" onClick={()=>{if(!draft.trim()){setRejection("Describe the assistance needed in the message field.");return;}if(!bridgeCommand({type:"geo-command",action:"start",text:draft.trim()}))setRejection("Bridge offline");}}>Request geographically scoped help</button>
          <button type="button" onClick={()=>{if(!draft.trim()){setRejection("Describe the assistance needed in the message field.");return;}if(!window.confirm("Location may be unknown. This two-hop emergency broadcast cannot guarantee regional isolation. Continue?"))return;if(!bridgeCommand({type:"geo-command",action:"fallback",text:draft.trim()}))setRejection("Bridge offline");}}>Limited emergency broadcast without location</button>
          {search&&<p>Search stage {search.stage+1} · {search.paused?"Paused":"Active"} <button type="button" onClick={()=>bridgeCommand({type:"geo-command",action:"stop",root:search.root})}>Pause</button></p>}
          <p className="eyebrow section-label">OPTIONAL INCIDENT GROUPS</p>
          <div className="monitor-list">{groups.map(id=><button key={id} className="peer-row" onClick={()=>setActiveGroup(id)}>{id===activeGroup?"● ":""}{id}</button>)}</div>
          <input aria-label="Incident ID" placeholder="Incident ID (e.g. flood-demo)" value={groupInput} onChange={e=>setGroupInput(e.target.value)}/>
          <button type="button" className="send-button" onClick={()=>{const id=groupInput.trim().toLowerCase();if(id){changeGroup("join",id);setGroupInput("");}}}>Create / Join incident</button>
          <button type="button" disabled={activeGroup==="general"} onClick={()=>changeGroup("leave",activeGroup)}>Leave selected incident</button>
          <p className="sidebar-note">Share the incident ID offline. Groups filter chat; they are not private.</p>
          <p className="eyebrow section-label">NETWORK</p>
          <a className="view-link" href={`/admin?bridge=${bridgePort}`}>Open monitoring view ↗</a>

          <div className="network-info">
            <span className={`status-dot ${networkStatus}`} />
            <div>
              <strong>{statusLabel(networkStatus)}</strong>
              <p>
                {networkStatus === "connected"
                  ? "Browser is connected to the local bridge."
                  : networkStatus === "connecting"
                    ? "Connecting to the local messaging bridge."
                    : "Cannot currently reach the local bridge."}
              </p>
            </div>
          </div>

          <div className="network-info">
            <span className="status-dot connected" />
            <div>
              <strong>Connected peers: {peerCount}</strong>
              <p>
                Number of libp2p peers connected to this device.
              </p>
            </div>
          </div>

          <div className="sidebar-note">
            <strong>Prototype status</strong>
            <p>
              MESHDROP is under development. Do not rely on it
              for real emergency communications.
            </p>
          </div>
        </aside>

        <section className="chat-panel">
          <header className="chat-header">
            <div className="avatar">✳</div>
            <div>
              <h2>{activeGroup==="general"?"General channel":activeGroup}</h2>
              <p>MESHDROP network conversation</p>
            </div>
          </header>

          <div className="messages">
            {visible.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">⌁</div>
                <h2>Your channel is ready</h2>
                <p>
                  Send a test message. Keep the bridge and at
                  least one subscribed peer running to test
                  network delivery.
                </p>
              </div>
            ) : (
              visible.map((message) => {
                const emergency = message.priority === "sos";

                return (
                  <article className="message" key={message.id}>
                    <div className="message-meta">
                      <strong>{message.sender}</strong>
                      <span>{(message.priority ?? "normal").toUpperCase()}</span>
                      <time>
                        {new Date(
                          message.timestamp
                        ).toLocaleTimeString()}
                      </time>
                    </div>

                    <div
                      className={
                        emergency
                          ? "message-bubble emergency"
                          : "message-bubble"
                      }
                    >
                      {message.text}
                    </div>
                    {message.scope?.kind==="request"&&message.hop!==0&&<button type="button" onClick={()=>bridgeCommand({type:"geo-command",action:"offer",root:message.scope!.root})}>Offer assistance</button>}
                  </article>
                );
              })
            )}
          </div>

          <form
            className="composer"
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage();
            }}
          >
            <label>Max hops <select value={maxHops} onChange={e=>setMaxHops(Number(e.target.value))}>{[1,2,3,4,5,6,7,8].map(n=><option key={n}>{n}</option>)}</select></label>
            <input
              maxLength={4096}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Write a message..."
              aria-label="Message"
            />

            <button className="send-button" type="submit">
              Send ↗
            </button>

            <button className="send-button" type="button" onClick={() => sendMessage("important")}>Important</button>
            <button
              className="emergency-button"
              type="button"
              onClick={() => sendMessage("sos")}
              title="Send an emergency test message"
            >
              🚨 SOS
            </button>
          </form>

          {admission.some(x=>x.priority!=="normal"&&(x.group??"general")===activeGroup)&&<section className="sidebar-note"><strong>Urgent outgoing messages</strong>{admission.filter(x=>x.priority!=="normal"&&(x.group??"general")===activeGroup).slice(-10).reverse().map(x=><p key={x.id}><b>{x.priority.toUpperCase()}</b> · {x.state}<br/>{x.text}</p>)}<p>Queued does not mean delivered. Use official emergency services when available.</p></section>}
          {rejection && <p role="alert" className="sidebar-note">{rejection}</p>}
          <footer className="chat-footer">
            {networkStatus === "connected"
              ? "Connected to the local bridge. End-to-end peer delivery must be verified separately."
              : "Messages may appear locally, but network delivery is not currently confirmed."}
          </footer>
        </section>
      </section>
    </main>
  );
}
