import {type Scope,type Location,stages} from "./geo";
export type Search={root:string;text:string;started:number;stage:number;paused:boolean;center?:Location;outcome?:"accepted"|"cancelled"|"expired"};
export function matchesRequest(s:Search,scope:Scope,requester:string){
 return scope.root===s.root&&scope.requester===requester&&scope.stage<=s.stage&&JSON.stringify(scope.center)===JSON.stringify(s.center);
}
export function validClosure(scope:Scope,origin:string){return scope.kind==="close"&&scope.requester===origin;}
export function closureExpiry(s:Search){return s.started+30*60_000;}
export function stageId(root:string,stage:number){return root+"-"+stage;}
export function closureScope(s:Search,requester:string):Scope|undefined{
 if(!s.center)return undefined;
 // Cover the largest emitted stage, never a new search area.
 return {root:s.root,center:s.center,stage:Math.min(s.stage,stages.length-1),kind:"close",requester};
}
