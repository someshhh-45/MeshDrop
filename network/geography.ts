// WGS84 coordinates; GeoJSON positions are longitude, latitude.
export type Fix={latitude:number;longitude:number;accuracy:number;timestamp:number};
export type GeographicLocation=Fix & {region:string;dataset:string;mode:"gps"};
type Point=[number,number];
type Polygon=Point[][];
export type Boundary={id:string;polygons:Polygon[]};
export function validFix(value:unknown,now=Date.now()):value is Fix{
  if(!value||typeof value!=="object")return false;
  const f=value as Fix;
  return Number.isFinite(f.latitude)&&Math.abs(f.latitude)<=90&&Number.isFinite(f.longitude)&&Math.abs(f.longitude)<=180&&Number.isFinite(f.accuracy)&&f.accuracy>=0&&f.accuracy<=100&&Number.isFinite(f.timestamp)&&f.timestamp<=now+5000&&f.timestamp>=now-60000;
}
export function distanceKm(a:Pick<Fix,"latitude"|"longitude">,b:Pick<Fix,"latitude"|"longitude">){
  const rad=Math.PI/180;
  const h=Math.sin((b.latitude-a.latitude)*rad/2)**2+Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin((b.longitude-a.longitude)*rad/2)**2;
  return 6371.0088*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))));
}
function insideRing(x:number,y:number,ring:Point[]){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [xi,yi]=ring[i], [xj,yj]=ring[j];
    if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)inside=!inside;
  }
  return inside;
}
// Index validated, immutable offline packs only. Ad-hoc polygons still use the full scan.
const bounds=new WeakMap<Polygon,{west:number;east:number;south:number;north:number}>();
export function parseBoundaries(input:unknown):Boundary[]{
  if(!input||typeof input!=="object")throw Error("Invalid boundary collection");
  const obj=input as {type?:unknown;features?:unknown};
  if(obj.type!=="FeatureCollection"||!Array.isArray(obj.features)||obj.features.length===0||obj.features.length>10000)throw Error("Invalid boundary collection");
  const ids=new Set<string>();
  return obj.features.map(f=>{
    const id=f?.properties?.shapeID;
    if(typeof id!=="string"||!id||id.length>128||ids.has(id))throw Error("Missing or duplicate shapeID");
    ids.add(id);
    const polygons=f.geometry?.type==="Polygon"?[f.geometry.coordinates]:f.geometry?.type==="MultiPolygon"?f.geometry.coordinates:null;
    if(!Array.isArray(polygons)||!polygons.length)throw Error("Unsupported boundary geometry");
    for(const poly of polygons){if(!Array.isArray(poly)||!poly.length)throw Error("Invalid polygon");for(const ring of poly){if(!Array.isArray(ring)||ring.length<4||ring.some((v:unknown)=>!Array.isArray(v)||v.length<2||!Number.isFinite(v[0])||!Number.isFinite(v[1])||Math.abs(v[0])>180||Math.abs(v[1])>90)||ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])throw Error("Invalid ring");}}
    for(const polygon of polygons as Polygon[]){
      let west=180,east=-180,south=90,north=-90;
      for(const ring of polygon)for(const [i,[x,y]] of ring.entries()){
        if(i&&Math.abs(x-ring[i-1][0])>180)throw Error('Unsupported antimeridian crossing');
        west=Math.min(west,x);east=Math.max(east,x);south=Math.min(south,y);north=Math.max(north,y);
      }
      bounds.set(polygon,{west,east,south,north});
    }
    return {id,polygons:polygons as Polygon[]};
  });
}
// Reject any boundary edge intersecting the conservative local uncertainty rectangle.
// Intended for regional non-antimeridian datasets, not certified surveying.
function crossesBox(a:Point,b:Point,x:number,y:number,dx:number,dy:number){
 let lo=0,hi=1;
 for(const [start,delta,min,max] of [[a[0],b[0]-a[0],x-dx,x+dx],[a[1],b[1]-a[1],y-dy,y+dy]]){
  if(delta===0){if(start<min||start>max)return false;continue;}
  const t1=(min-start)/delta,t2=(max-start)/delta;
  lo=Math.max(lo,Math.min(t1,t2));hi=Math.min(hi,Math.max(t1,t2));if(lo>hi)return false;
 }
 return true;
}
export function resolveRegion(f:Fix,boundaries:Boundary[]):string|undefined{
 if(!Number.isFinite(f.accuracy)||f.accuracy<0||f.accuracy>100||Math.abs(f.latitude)>85)return undefined;
 const dy=(f.accuracy+1)/110000,dx=dy/Math.cos((Math.abs(f.latitude)+dy)*Math.PI/180);
 const x=f.longitude,y=f.latitude;
 if(Math.abs(x)+dx>=180)return undefined;
 const matches:string[]=[];
 for(const b of boundaries){
  let inside=false;
  for(const poly of b.polygons){
   const box=bounds.get(poly);
   if(box&&(x+dx<box.west||x-dx>box.east||y+dy<box.south||y-dy>box.north))continue;
   for(const ring of poly)for(let i=1;i<ring.length;i++){
    if(Math.abs(ring[i][0]-ring[i-1][0])>180)return undefined;
    if(crossesBox(ring[i-1],ring[i],x,y,dx,dy))return undefined;
   }
   if(insideRing(x,y,poly[0])&&!poly.slice(1).some(r=>insideRing(x,y,r)))inside=true;
  }
  if(inside)matches.push(b.id);
 }
 return matches.length===1?matches[0]:undefined;
}
