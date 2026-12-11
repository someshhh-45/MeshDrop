
export type Priority = "normal" | "important" | "sos";
export type MeshMessage = {
  id: string;
  sender: string;
  text: string;
  timestamp: number;
  maxHops?: number;
  priority?: Priority;
  scope?: {root:string;kind:"request"|"offer"|"close";stage:number};
  hop?:number;
  group?: string;
};

export type MessageListener = (message: MeshMessage) => void;

export type NetworkStatus =
  | "connecting"
  | "connected"
  | "disconnected";

export type StatusListener = (status: NetworkStatus) => void;
export type PeerCountListener = (count: number) => void;

const listeners = new Set<MessageListener>();
const statusListeners = new Set<StatusListener>();
const peerCountListeners = new Set<PeerCountListener>();

const pendingMessages: MeshMessage[] = [];
const seenMessageIds = new Set<string>();
const receivedMessages = new Map<string, MeshMessage>();
const requestedPort = new URLSearchParams(window.location.search).get("bridge") ?? "8787";
export const bridgePort = /^\d{4,5}$/.test(requestedPort) && Number(requestedPort) >= 1024 && Number(requestedPort) <= 65535 ? requestedPort : "8787";
export type MonitorSnapshot = { security?: { verified: number; invalid: number; duplicates: number; rateLimited: number; capacityRejected: number; priorityRejected?: Record<Priority,number> }; dtn?: { queued?: {important:number;sos:number}; queueExpired?:number; stored: number; priorityStored?: Record<Priority,number>; relayable: number; sentLinks: number; pendingLinks?: number; expired: number }; nodes: { id: string; neighbors: string[]; groups?:string[]; observedAt: number }[]; activity: { id: string; origin: string; observer: string; kind: string; timestamp: number; from?: string; hop?: number; maxHops?: number; group?:string }[] };
export type AdmissionStatus = {id:string;priority:Priority;group?:string;state:string;at:number;text?:string};
const admissionStatuses=new Map<string,AdmissionStatus>();
const admissionListeners=new Set<(rows:AdmissionStatus[])=>void>();
export function subscribeToAdmission(listener:(rows:AdmissionStatus[])=>void){admissionListeners.add(listener);listener([...admissionStatuses.values()]);connectToBridge();return()=>{admissionListeners.delete(listener);};}
let memberships=["general"];
const groupListeners=new Set<(groups:string[])=>void>();
export function subscribeToGroups(listener:(groups:string[])=>void){groupListeners.add(listener);listener(memberships);connectToBridge();return()=>{groupListeners.delete(listener);};}
export function changeGroup(action:"join"|"leave",group:string){if(socket?.readyState!==WebSocket.OPEN){window.dispatchEvent(new CustomEvent("meshdrop-rejected",{detail:"Bridge offline"}));return;}socket.send(JSON.stringify({type:"group-command",action,group}));}
let monitor: MonitorSnapshot = { nodes: [], activity: [] };
const monitorListeners = new Set<(value: MonitorSnapshot) => void>();
export function subscribeToMonitor(listener: (value: MonitorSnapshot) => void) {
  monitorListeners.add(listener);
  listener(monitor);
  connectToBridge();
  return () => { monitorListeners.delete(listener); };
}
function setMonitor(value: MonitorSnapshot) {
  monitor = value;
  for (const listener of monitorListeners) listener(value);
}

export function bridgeCommand(data:Record<string,unknown>){if(socket?.readyState!==WebSocket.OPEN)return false;socket.send(JSON.stringify(data));return true;}
let socket: WebSocket | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

let currentStatus: NetworkStatus = "disconnected";
let currentPeerCount = 0;
let shouldReconnect = true;

function setNetworkStatus(status: NetworkStatus) {
  currentStatus = status;

  for (const listener of statusListeners) {
    listener(status);
  }
}

function setPeerCount(count: number) {
  currentPeerCount = count;

  for (const listener of peerCountListeners) {
    listener(count);
  }
}

function notifyListeners(message: MeshMessage) {
  if (seenMessageIds.has(message.id)) return;

  seenMessageIds.add(message.id);
  receivedMessages.set(message.id, message);
  if (receivedMessages.size > 500) receivedMessages.delete(receivedMessages.keys().next().value!);

  for (const listener of listeners) {
    listener(message);
  }

  // Prevent unlimited memory growth.
  if (seenMessageIds.size > 2000) {
    const oldestIds = seenMessageIds.values();

    for (let i = 0; i < 500; i++) {
      const next = oldestIds.next();
      if (next.done) break;
      seenMessageIds.delete(next.value);
    }
  }
}

function sendToBridge(message: MeshMessage) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    pendingMessages.push(message);
    connectToBridge();
    return;
  }

  socket.send(JSON.stringify({
    type: "publish",
    message,
  }));
}

function connectToBridge() {
  if (
    typeof window === "undefined" ||
    !shouldReconnect ||
    (socket &&
      (socket.readyState === WebSocket.OPEN ||
        socket.readyState === WebSocket.CONNECTING))
  ) {
    return;
  }

  setNetworkStatus("connecting");


  const connection = new WebSocket(
    `ws://127.0.0.1:${bridgePort}`,
  );

  socket = connection;

  // IMPORTANT: Update the UI when the bridge connection succeeds.
  connection.addEventListener("open", () => {
    if (socket !== connection) return;

    console.info("Connected to MESHDROP network bridge.");

    setNetworkStatus("connected");

    // Send messages that were queued while disconnected.
    while (
      pendingMessages.length > 0 &&
      connection.readyState === WebSocket.OPEN
    ) {
      const message = pendingMessages.shift()!;

      connection.send(JSON.stringify({
        type: "publish",
        message,
      }));
    }
  });

  // Receive peer count and chat messages.
  connection.addEventListener("message", (event) => {
    try {
      const payload: unknown = JSON.parse(String(event.data));

      if (typeof payload !== "object" || payload === null) {
        return;
      }

      const data = payload as {
        type?: string;
        peerCount?: number;
        message?: MeshMessage;
        nodes?: MonitorSnapshot["nodes"];
        activity?: MonitorSnapshot["activity"];
        dtn?: MonitorSnapshot["dtn"];
        security?: MonitorSnapshot["security"];
        reason?: string;
        id?: string;
        priority?: Priority;
        group?:string;
        groups?:string[];
        state?:string;
        at?:number;
        text?:string;
      };

      if(data.type==="location-status"||data.type==="geo-search")window.dispatchEvent(new CustomEvent("meshdrop-"+data.type,{detail:data}));
      if(data.type==="groups"&&Array.isArray(data.groups)){memberships=data.groups;for(const listener of groupListeners)listener(memberships);}
      if(data.type==="admission-status"&&data.id&&data.priority&&data.state&&typeof data.at==="number"){admissionStatuses.set(data.id,{id:data.id,priority:data.priority,group:data.group,state:data.state,at:data.at,text:data.text});if(admissionStatuses.size>100)admissionStatuses.delete(admissionStatuses.keys().next().value!);for(const listener of admissionListeners)listener([...admissionStatuses.values()]);}
      if (data.type === "publish-rejected") window.dispatchEvent(new CustomEvent("meshdrop-rejected",{detail:data.reason ?? "Message rejected"}));
      if (data.type === "monitor" && Array.isArray(data.nodes) && Array.isArray(data.activity)) setMonitor({nodes: data.nodes, activity: data.activity, dtn: data.dtn, security: data.security});
      if (
        typeof data.peerCount === "number" &&
        Number.isFinite(data.peerCount)
      ) {
        setPeerCount(data.peerCount);
      }

      if (
        data.type === "message" &&
        data.message &&
        typeof data.message.id === "string" &&
        typeof data.message.sender === "string" &&
        typeof data.message.text === "string" &&
        typeof data.message.timestamp === "number"
      ) {
        console.debug(`[bridge:${bridgePort}] Received message`, data.message.id);
        notifyListeners(data.message);
      }
    } catch (error) {
      console.error("Invalid bridge message:", error);
    }
  });

  // Handle bridge disconnection and reconnect.
  connection.addEventListener("close", () => {
    if (socket !== connection) return;

    socket = null;

    setNetworkStatus("disconnected");
    setPeerCount(0);
  setMonitor({ nodes: [], activity: [] });

    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
    }

    if (shouldReconnect) {
      reconnectTimer = setTimeout(connectToBridge, 2000);
    }
  });

  connection.addEventListener("error", (error) => {
    console.error("MESHDROP bridge connection error:", error);
  });
}

export function subscribeToMessages(
  listener: MessageListener,
): () => void {
  listeners.add(listener);
  for (const message of receivedMessages.values()) listener(message);
  connectToBridge();

  return () => {
    listeners.delete(listener);
  };
}

export function subscribeToNetworkStatus(
  listener: StatusListener,
): () => void {
  statusListeners.add(listener);
  listener(currentStatus);
  connectToBridge();

  return () => {
    statusListeners.delete(listener);
  };
}

export function subscribeToPeerCount(
  listener: PeerCountListener,
): () => void {
  peerCountListeners.add(listener);
  listener(currentPeerCount);
  connectToBridge();

  return () => {
    peerCountListeners.delete(listener);
  };
}

export function publishLocalMessage(
  sender: string,
  text: string,
  maxHops = 3,
  priority: Priority = "normal",
  group = "general",
): MeshMessage {
  const message: MeshMessage = {
    id: crypto.randomUUID(),
    sender,
    text,
    timestamp: Date.now(),
    maxHops,
    priority,
    group,
  };

  // Display immediately and publish through the bridge.
  sendToBridge(message);

  return message;
}

export function disconnectFromBridge() {
  shouldReconnect = false;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
  }

  socket?.close();
  socket = null;

  setNetworkStatus("disconnected");
  setPeerCount(0);
  setMonitor({ nodes: [], activity: [] });
}
