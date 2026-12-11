import mdns from 'multicast-dns';
import {networkInterfaces} from 'node:os';
export type Endpoint={host:string;port:number};
export class Discovery {
 private dns=mdns({interface:"0.0.0.0"});private hosts=new Map<string,{host:string;until:number}>();private services=new Map<string,{target:string;port:number;until:number}>();private timer:NodeJS.Timeout;
 private service='_meshdrop-app._tcp.local';private instance:string;private hostname:string;
 constructor(id:string,private port:number){
  this.instance='MeshDrop-PC-'+id.slice(0,12)+'.'+this.service;this.hostname='meshdrop-'+id.slice(0,12)+'.local';
  this.dns.on('error',()=>{});
  this.dns.on('query',q=>{if(q.questions.some(x=>[this.service,this.instance,this.hostname].includes(x.name)))this.announce();});
  this.dns.on('response',response=>{for(const r of [...response.answers,...(response.additionals??[])]){
   if(r.type==='OPT')continue;
   const until=Date.now()+Math.min(r.ttl??0,120)*1000;
   if(r.type==='A'&&this.hosts.size<256)this.hosts.set(r.name,{host:r.data,until});
   if(r.type==='SRV'&&r.name.endsWith('.'+this.service)&&r.name!==this.instance&&this.services.size<64)this.services.set(r.name,{target:r.data.target,port:r.data.port,until});
  }});
  this.timer=setInterval(()=>{this.announce();this.dns.query({questions:[{name:this.service,type:'PTR'}]});for(const [k,v]of this.services)if(v.until<=Date.now())this.services.delete(k);for(const [k,v]of this.hosts)if(v.until<=Date.now())this.hosts.delete(k);},5000);
 }
 private announce(){let ips:string[]=[];try{ips=Object.values(networkInterfaces()).flat().filter(a=>a?.family==='IPv4'&&!a.internal).map(a=>a!.address);}catch{/* No permitted interface enumeration; do not invent reachable addresses. */}this.dns.respond({answers:[{name:this.service,type:'PTR',ttl:120,data:this.instance},{name:this.instance,type:'SRV',ttl:120,data:{port:this.port,target:this.hostname,priority:0,weight:0}},...ips.map(ip=>({name:this.hostname,type:'A' as const,ttl:120,data:ip}))]});}
 endpoints():Endpoint[]{return [...this.services.values()].flatMap(s=>{const h=this.hosts.get(s.target);return h&&h.until>Date.now()&&s.until>Date.now()&&s.port>0&&s.port<=65535?[{host:h.host,port:s.port}]:[];});}
 close(){clearInterval(this.timer);this.dns.destroy();}
}
