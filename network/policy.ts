export type Priority = "normal" | "important" | "sos";
export const policy = { normal: { burst: 10, refill: 10, remote: 20, storage: 350, rank: 0 }, important: { burst: 5, refill: 5, remote: 10, storage: 100, rank: 1 }, sos: { burst: 3, refill: 3, remote: 6, storage: 50, rank: 2 } } as const;
export function isPriority(value: unknown): value is Priority { return value === "normal" || value === "important" || value === "sos"; }
export const GENERAL = "general";
export function validGroup(v:unknown):v is string{return typeof v==="string"&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(v);}
