
import { createLibp2p } from "libp2p";
import { mdns } from "@libp2p/mdns";
import { gossipsub } from "@libp2p/gossipsub";
import { WebSocketServer, WebSocket } from "ws";
import { randomUUID } from "node:crypto";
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
const relayProtocol = "/meshdrop/bounded/1.0.0";
const traceTopic = "meshdrop/trace/1.0.0";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const peer = await createLibp2p({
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

const topic = "meshdrop/emergency/1.0.0";
const telemetryTopic = "meshdrop/topology/1.0.0";

const pubsub = peer.services.pubsub;

const bridgePort = Number(
  process.env.MESH_BRIDGE_PORT ?? 8787,
);

const wss = new WebSocketServer({
  host: "127.0.0.1",
  port: bridgePort,
});


type ChatMessage = { id: string; sender: string; text: string; timestamp: number; maxHops?: number };
type Envelope = ChatMessage & { origin: string; hop: number; maxHops: number; expiresAt: number };
const history = new Map<string, ChatMessage>();
function deliverToBrowsers(message: ChatMessage) {
  if (history.has(message.id)) return;
  history.set(message.id, message);
  if (history.size > 500) history.delete(history.keys().next().value!);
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

const topology = new Map<string, { id: string; neighbors: string[]; observedAt: number }>();
type Trace = { id: string; origin: string; observer: string; kind: string; timestamp: number; from?: string; hop?: number; maxHops?: number };
const activity: Trace[] = [];
const self = peer.peerId.toString();
function updateTopology() {
  topology.set(self, { id: self, neighbors: peer.getPeers().map(p => p.toString()), observedAt: Date.now() });
  for (const [id, row] of topology) if (Date.now() - row.observedAt > 20000) topology.delete(id);
}
function snapshot() {
  updateTopology();
  return JSON.stringify({ type: "monitor", nodes: [...topology.values()], activity });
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
  const row: Trace = { id, origin, observer: self, kind, timestamp: Date.now(), from, hop, maxHops };
  recordTrace(row);
  void pubsub.publish(traceTopic, encoder.encode(JSON.stringify(row))).catch(() => {});
}
pubsub.subscribe(traceTopic);

const seen = new Map<string, number>();
function validEnvelope(v: any): v is Envelope {
  return v && typeof v.id === "string" && v.id.length <= 128 &&
    typeof v.origin === "string" && v.origin.length <= 128 &&
    typeof v.sender === "string" && v.sender.length <= 128 &&
    typeof v.text === "string" && v.text.length > 0 && v.text.length <= 4096 &&
    Number.isFinite(v.timestamp) && Number.isFinite(v.expiresAt) &&
    v.expiresAt > Date.now() && v.expiresAt <= Date.now() + 31 * 60000 &&
    Number.isInteger(v.maxHops) && v.maxHops >= 1 && v.maxHops <= 8 &&
    Number.isInteger(v.hop) && v.hop >= 0 && v.hop <= v.maxHops;
}
async function forward(message: Envelope, previous?: string) {
  if (message.hop >= message.maxHops || message.expiresAt <= Date.now()) return;
  const next = { ...message, hop: message.hop + 1 };
  await Promise.allSettled(peer.getPeers().filter(p => p.toString() !== previous && p.toString() !== message.origin).map(async target => {
    try {
      const stream = await peer.dialProtocol(target, relayProtocol, { signal: AbortSignal.timeout(5000) });
      stream.send(encoder.encode(JSON.stringify(next) + "\n"));
      await stream.close();
    } catch { observe(message.id, message.origin, "send-failed", target.toString(), next.hop, next.maxHops); }
  }));
}
async function accept(message: Envelope, previous?: string) {
  if (!validEnvelope(message)) return;
  for (const [id, expiry] of seen) if (expiry <= Date.now()) seen.delete(id);
  const key = message.origin + ":" + message.id;
  if (seen.has(key) || seen.size >= 10000) return;
  seen.set(key, message.expiresAt);
  deliverToBrowsers(message);
  observe(message.id, message.origin, previous ? "received" : "published", previous, message.hop, message.maxHops);
  if (message.hop === message.maxHops) observe(message.id, message.origin, "hop-limit", previous, message.hop, message.maxHops);
  else await forward(message, previous);
}
await peer.handle(relayProtocol, async (stream, connection) => {
  let buffer = "";
  const decode = new TextDecoder();
  const previous = connection.remotePeer.toString();
  stream.addEventListener("message", event => {
    buffer += decode.decode(event.data.subarray(), { stream: true });
    if (buffer.length > 24000) { buffer = ""; void stream.close().catch(() => {}); return; }
    const end = buffer.indexOf("\n");
    if (end < 0) return;
    const frame = buffer.slice(0, end);
    buffer = "";
    try {
      const value = JSON.parse(frame);
      if (validEnvelope(value) && value.hop >= 1 && value.origin !== self && (value.hop !== 1 || value.origin === previous)) void accept(value, previous);
    } catch { /* invalid frame */ }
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


  socket.send(snapshot());
  for (const message of history.values()) {
    socket.send(JSON.stringify({ type: "message", message }));
  }

socket.on("message", async (raw) => {
  try {
    const payload = JSON.parse(raw.toString());

    if (payload.type === "lab-command") {
      if (!labMode) return;
      const reply = (ok: boolean, error?: string) => socket.send(JSON.stringify({ type: "lab-result", requestId: payload.requestId, ok, error }));
      try {
        if (payload.action === "reset") {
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
    const envelope: Envelope = { ...message, sender: String(message.sender).slice(0,128), origin: self, hop: 0, maxHops, expiresAt: Date.now() + 30 * 60000 };
    if (!validEnvelope(envelope)) return;
    await accept(envelope);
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
          ["published","received","hop-limit","send-failed"].includes(v.kind) &&
          Number.isInteger(v.hop) && Number.isInteger(v.maxHops) && v.hop >= 0 && v.hop <= v.maxHops && v.maxHops <= 8 &&
          (v.from === undefined || (typeof v.from === "string" && v.from.length <= 128))) {
        recordTrace({ id: v.id, origin: v.origin, observer: event.detail.from.toString(), kind: v.kind, timestamp: Date.now(), from: v.from, hop: v.hop, maxHops: v.maxHops });
      }
    } catch { /* malformed trace */ }
    return;
  }
  if (event.detail.topic === telemetryTopic) {
    try {
      const report = JSON.parse(raw);
      const id = event.detail.from.toString();
      if (id !== self && Array.isArray(report.neighbors) && report.neighbors.length <= 100 && report.neighbors.every((x: unknown) => typeof x === "string" && x.length <= 128)) {
        if (topology.size < 256 || topology.has(id)) topology.set(id, { id, neighbors: [...new Set<string>(report.neighbors)], observedAt: Date.now() });
        broadcastMonitor();
      }
    } catch { /* malformed telemetry */ }
    return;
  }
  if (event.detail.topic !== topic) return;

  let message;

  try {
    message = JSON.parse(raw);
  } catch {
    message = {
      id: randomUUID(),
      sender: event.detail.from.toString(),
      text: raw,
      timestamp: Date.now(),
    };
  }

  console.log(
    "\nBroadcast received from",
    event.detail.from.toString(),
    message?.text,
  );

  if (!message || typeof message.text !== "string") return;
  if (typeof message.id === "string" && !history.has(message.id)) observe(message.id, event.detail.from.toString(), "received");
  deliverToBrowsers({
    id: typeof message.id === "string" ? message.id : randomUUID(),
    sender: typeof message.sender === "string" ? message.sender : event.detail.from.toString(),
    text: message.text,
    timestamp: typeof message.timestamp === "number" && Number.isFinite(message.timestamp) ? message.timestamp : Date.now(),
  });
});

pubsub.subscribe(topic);

console.log("Subscribed to topic:", topic);

//const message = `Emergency test from ${peer.peerId.toString()}`;

/*const publishTestMessage = async () => {
  const message =
    `Emergency test from ${peer.peerId.toString()}`;

  for (let attempt = 1; attempt <= 10; attempt++) {
    try {
      await pubsub.publish(
        topic,
        new TextEncoder().encode(message)
      );

      console.log("Broadcast sent:", message);
      return;
    } catch (error) {
      console.log(
        `Broadcast attempt ${attempt}/10 failed; retrying...`
      );

      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }

  console.error("Broadcast failed after 10 attempts.");
};

setTimeout(() => {
  void publishTestMessage();
}, 5000);*/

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
  wss.close();
  await peer.stop();
  process.exit(0);
});
