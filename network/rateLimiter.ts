type Bucket = { tokens: number; time: number };
export function createRateLimiter(clock:()=>number=Date.now, maxKeys=2048) {
  const buckets=new Map<string,Bucket>();
  return {
    allow(key:string,capacity:number,perMinute:number):boolean {
      if(!Number.isFinite(capacity)||capacity<1||!Number.isFinite(perMinute)||perMinute<=0)return false;
      const now=clock();
      if(buckets.size>=maxKeys&&!buckets.has(key)){
        for(const [k,v] of buckets)if(now-v.time>Math.max(120000, v.tokens===0?120000:0))buckets.delete(k);
        if(buckets.size>=maxKeys)return false;
      }
      const old=buckets.get(key);
      const tokens=old?Math.min(capacity,old.tokens+Math.max(0,now-old.time)*perMinute/60000):capacity;
      const allowed=tokens>=1;
      buckets.set(key,{tokens:allowed?tokens-1:tokens,time:now});
      return allowed;
    }
  };
}
