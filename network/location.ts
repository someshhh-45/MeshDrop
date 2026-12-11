import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {parseBoundaries,resolveRegion,validFix,type Fix,type GeographicLocation} from "./geography";
export function createLocationService(path:string){
  let boundaries:ReturnType<typeof parseBoundaries>=[],dataset="";
  try{const raw=readFileSync(path);boundaries=parseBoundaries(JSON.parse(raw.toString("utf8")));dataset=createHash("sha256").update(raw).digest("hex");}catch(error){console.warn("Geographic routing unavailable:",String(error));}
  let current:Fix|undefined;
  function resolve(f:unknown):GeographicLocation|undefined{
    if(!validFix(f)||!dataset)return undefined;
    const region=resolveRegion(f,boundaries);
    return region?{latitude:f.latitude,longitude:f.longitude,accuracy:f.accuracy,timestamp:f.timestamp,region,dataset,mode:"gps"}:undefined;
  }
  return {resolve,update(f:unknown){current=validFix(f)?f:undefined;return resolve(current);},clear(){current=undefined;},get(){return resolve(current);},ready:!!dataset};
}
