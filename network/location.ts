import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {cachedFix} from "./locationConfidence";
import {parseBoundaries,resolveRegion,validFix,type Fix,type GeographicLocation} from "./geography";
export function createLocationService(path:string){
  let boundaries:ReturnType<typeof parseBoundaries>=[],dataset="";
  try{const raw=readFileSync(path);boundaries=parseBoundaries(JSON.parse(raw.toString("utf8")));dataset=createHash("sha256").update(raw).digest("hex");}catch(error){console.warn("Geographic routing unavailable:",String(error));}
  let current:Fix|undefined;
  let sharing=false;
  function resolve(f:unknown):GeographicLocation|undefined{
    if(!validFix(f)||!dataset)return undefined;
    const region=resolveRegion(f,boundaries);
    return region?{latitude:f.latitude,longitude:f.longitude,accuracy:f.accuracy,timestamp:f.timestamp,region,dataset,mode:"gps"}:undefined;
  }
  function validateCenter(f:GeographicLocation){return !!dataset&&f.dataset===dataset&&resolveRegion(f,boundaries)===f.region;}
  function get(){
    if(!sharing)return undefined;
    const fix=cachedFix(current);
    if(!fix||!dataset)return undefined;
    const region=resolveRegion(fix,boundaries);
    return region?{...fix,region,dataset,mode:"gps" as const}:undefined;
  }
  return {resolve,validateCenter,update(f:unknown){sharing=true;if(validFix(f)&&(!current||f.timestamp>=current.timestamp))current=f;return get();},clear(){sharing=false;current=undefined;},get,ready:!!dataset};
}
