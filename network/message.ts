import { type Scope, validScope, stages } from "./geo";
import { type Priority, validGroup, isPriority } from "./policy";
export type ChatMessage = { id: string; sender: string; text: string; timestamp: number; maxHops?: number; priority?: Priority; group?: string; scope?: Scope };
export type Envelope = ChatMessage & { origin: string; hop: number; maxHops: number; expiresAt: number; priority: Priority; group: string; publicKey?: string; signature?: string };
export function validEnvelope(v: any): v is Envelope {
  return v && (v.scope===undefined || (validScope(v.scope)&&v.maxHops===stages[v.scope.stage].hops&&(v.scope.kind==="offer"||v.origin===v.scope.requester))) && validGroup(v.group) && isPriority(v.priority) && typeof v.id === "string" && v.id.length <= 128 &&
    typeof v.origin === "string" && v.origin.length <= 128 &&
    typeof v.sender === "string" && v.sender.length <= 128 &&
    typeof v.text === "string" && v.text.length > 0 && v.text.length <= 4096 &&
    Number.isFinite(v.timestamp) && Number.isFinite(v.expiresAt) &&
    v.timestamp <= Date.now() + 5000 && v.expiresAt > v.timestamp && v.expiresAt - v.timestamp <= 30 * 60000 &&
    v.expiresAt > Date.now() && v.expiresAt <= Date.now() + 31 * 60000 &&
    Number.isInteger(v.maxHops) && v.maxHops >= 1 && v.maxHops <= 8 &&
    Number.isInteger(v.hop) && v.hop >= 0 && v.hop <= v.maxHops;
}
