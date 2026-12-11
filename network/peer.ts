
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
const protocol = "/meshdrop/chat/1.0.0";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const peer = await createLibp2p({
  addresses: {
    listen: [process.env.MESH_LISTEN_ADDRESS ?? "/ip4/0.0.0.0/tcp/0"],
  },
  transports: [tcp()],
  peerDiscovery: [mdns({ serviceTag: "_meshdrop._udp.local" })],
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


type ChatMessage = { id: string; sender: string; text: string; timestamp: number };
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
const activity: { id: string; origin: string; observer: string; kind: string; timestamp: number }[] = [];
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
function observe(id: string, origin: string, kind: string) {
  activity.unshift({ id, origin, observer: self, kind, timestamp: Date.now() });
  if (activity.length > 100) activity.pop();
  broadcastMonitor();
}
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

    const deadline = Date.now() + 10_000;

    while (
      pubsub.getPeers(topic).length === 0 &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }

    if (pubsub.getPeers(topic).length === 0) {
      console.warn(
        "Message not broadcast: no peers subscribed to the topic.",
      );
      return;
    }

    await pubsub.publish(
      topic,
      encoder.encode(JSON.stringify(message)),
    );

    deliverToBrowsers(message);
    observe(message.id, self, "published");
    console.log("Browser message published:", message.text);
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

if (targetAddress) {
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
