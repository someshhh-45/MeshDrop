import type {Body} from './protocol';
import {distanceKm,type Fix} from '../geography';

export type Observation={body:Body;role?:string;copies:string[]};
export function rescueCases(observations:Observation[],self:string,fix:Fix|undefined,regionNames:Map<string,string>,now=Date.now()){
 const groups=new Map<string,Observation[]>();
 for(const observation of observations){
  const b=observation.body;
  if(b.expires<=now||!['request','offer','accepted','cancelled','resolved'].includes(b.kind))continue;
  const key=b.requester+':'+b.root;
  const items=groups.get(key)??[];
  items.push(observation);
  groups.set(key,items);
 }
 return [...groups.values()].flatMap(items=>{
  const requests=items.filter(o=>o.body.kind==='request'&&o.body.origin===o.body.requester).sort((a,b)=>b.body.stage-a.body.stage);
  if(!requests.length)return [];
  const b=requests[0].body;
  const same=items.filter(({body:x})=>x.created===b.created&&x.expires===b.expires&&x.category===b.category&&
    x.region===b.region&&x.dataset===b.dataset&&x.policy===b.policy&&JSON.stringify(x.position)===JSON.stringify(b.position));
  const end=['resolved','cancelled','accepted'].map(kind=>same.find(o=>o.body.kind===kind&&o.body.origin===b.requester)).find(Boolean);
  const offers=same.filter(({body:x})=>x.kind==='offer'&&x.origin!==b.requester&&x.stage<=b.stage)
   .map(({body:x,role})=>({peer:x.origin,role,accepted:x.id===end?.body.acceptedOffer}))
   .sort((a,c)=>Number(c.accepted)-Number(a.accepted)).filter((o,i,list)=>list.findIndex(v=>v.peer===o.peer)===i);
  const [latitude,longitude,accuracy,at]=b.position;
  const status=end?.body.kind??(offers.length?'offered':'open');
  return [{id:b.id,root:b.root,requester:b.requester,local:self===b.requester,category:b.category,text:b.text,
    created:b.created,expires:b.expires,latitude,longitude,accuracy,at,region:regionNames.get(b.region)??b.region,
    distance:fix?Math.round(distanceKm(fix,{latitude,longitude})*1000):null,status,offers,
    copies:new Set(requests.flatMap(o=>o.copies)).size}];
 }).sort((a,b)=>priority(a)-priority(b)||a.created-b.created);
}
function priority(c:{status:string;category:string}){
 const rank:Record<string,number>={open:0,offered:2,accepted:4,cancelled:6,resolved:6};
 return rank[c.status]+Number(!['Rescue','Medical'].includes(c.category));
}
