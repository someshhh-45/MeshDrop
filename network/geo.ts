// Lab-only geographic policy. Coordinates and region labels are simulated, not GPS.
import {distanceKm, type GeographicLocation} from "./geography";
export type Location = { x: number; y: number; region: "A" | "B"; mode?:undefined } | GeographicLocation;
export type Scope = { root: string; center: Location; stage: number; kind: "request" | "offer" | "close"; requester: string };
export const stages = [
  { after: 0, radius: 0.5, hops: 2 },
  { after: 30_000, radius: 1, hops: 3 },
  { after: 60_000, radius: 2, hops: 5 },
  { after: 120_000, radius: 4, hops: 8 },
] as const;
export function labLocation(port: number): Location | undefined {
  const points: Record<number, Location> = {
    8787: { x: 0, y: 0, region: "A" },
    8788: { x: 0.3, y: 0, region: "A" },
    8789: { x: 0.8, y: 0, region: "A" },
    8790: { x: 1.2, y: 0, region: "B" },
  };
  return points[port];
}
export function validScope(v: unknown): v is Scope {
  if (!v || typeof v !== "object") return false;
  const s = v as Scope;
  return typeof s.root === "string" && s.root.length > 0 && s.root.length <= 128 &&
    typeof s.requester === "string" && s.requester.length > 0 && s.requester.length <= 128 &&
    Number.isInteger(s.stage) && s.stage >= 0 && s.stage < stages.length &&
    (s.kind === "request" || s.kind === "offer" || s.kind === "close") &&
    validCenter(s.center);
}
export function validCenter(c:unknown):c is Location {
  if(!c||typeof c!=="object")return false;
  const v=c as Location;
  if(v.mode==="gps")return Number.isFinite(v.latitude)&&Math.abs(v.latitude)<=90&&Number.isFinite(v.longitude)&&Math.abs(v.longitude)<=180&&Number.isFinite(v.accuracy)&&v.accuracy>=0&&v.accuracy<=100&&Number.isFinite(v.timestamp)&&typeof v.region==="string"&&v.region.length>0&&v.region.length<=128&&typeof v.dataset==="string"&&/^[a-f0-9]{64}$/.test(v.dataset);
  return v.mode===undefined&&Number.isFinite(v.x)&&Number.isFinite(v.y)&&(v.region==="A"||v.region==="B");
}
export function eligible(scope: Scope, location: Location | undefined): boolean {
  if(!validScope(scope)||!location||!validCenter(location)||location.region!==scope.center.region)return false;
  const center=scope.center;
  if(center.mode==="gps"&&location.mode==="gps")return center.dataset===location.dataset&&distanceKm(center,location)+(center.accuracy+location.accuracy)/1000<=stages[scope.stage].radius;
  if(center.mode===undefined&&location.mode===undefined)return Math.hypot(location.x-center.x,location.y-center.y)<=stages[scope.stage].radius;
  return false;
}
export function nextStage(current: number, elapsed: number, paused: boolean): number | undefined {
  if (paused || current >= stages.length - 1) return undefined;
  return elapsed >= stages[current + 1].after ? current + 1 : undefined;
}
