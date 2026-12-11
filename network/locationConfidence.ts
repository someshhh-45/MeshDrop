import {validFix,type Fix} from "./geography";

// Cached evidence is deliberately short lived. This assumed movement bound is
// a policy heuristic, not proof that a device remained within a region.
export function cachedFix(fix:Fix|undefined,now=Date.now()):Fix|undefined {
  if(!fix||!validFix(fix,fix.timestamp)||fix.timestamp>now+5000)return undefined;
  const age=Math.max(0,now-fix.timestamp);
  if(age>90_000)return undefined;
  const accuracy=fix.accuracy+Math.max(0,age-10_000)/1000*3;
  if(accuracy>100)return undefined;
  return {...fix,accuracy};
}
export function fallbackHops():number{return 2;}
