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
export function parseBoundaries(input:unknown):Boundary[]{
  if(!input||typeof input!=="object")throw Error("Invalid boundary collection");
  const obj=input as {type?:unknown;features?:unknown};
  if(obj.type!=="FeatureCollection"||!Array.isArray(obj.features)||obj.features.length===0||obj.features.length>500)throw Error("Invalid boundary collection");
  const ids=new Set<string>();
  return obj.features.map(f=>{
    const id=f?.properties?.shapeID;
    if(typeof id!=="string"||!id||id.length>128||ids.has(id))throw Error("Missing or duplicate shapeID");
    ids.add(id);
    const polygons=f.geometry?.type==="Polygon"?[f.geometry.coordinates]:f.geometry?.type==="MultiPolygon"?f.geometry.coordinates:null;
    if(!Array.isArray(polygons)||!polygons.length)throw Error("Unsupported boundary geometry");
    for(const poly of polygons){if(!Array.isArray(poly)||!poly.length)throw Error("Invalid polygon");for(const ring of poly){if(!Array.isArray(ring)||ring.length<4||ring.some((v:unknown)=>!Array.isArray(v)||v.length<2||!Number.isFinite(v[0])||!Number.isFinite(v[1])||Math.abs(v[0])>180||Math.abs(v[1])>90)||ring[0][0]!==ring.at(-1)[0]||ring[0][1]!==ring.at(-1)[1])throw Error("Invalid ring");}}
    return {id,polygons:polygons as Polygon[]};
  });
}
// Sample an uncertainty envelope; this is conservative sampling, not a certified boundary proof.
export function resolveRegion(f:Fix,boundaries:Boundary[]):string|undefined{
  const lat=f.accuracy/111000, lon=lat/Math.max(0.01,Math.cos(f.latitude*Math.PI/180));
  const points=[[0,0],[-1,-1],[-1,1],[1,-1],[1,1],[0,-1],[0,1],[-1,0],[1,0]];
  let region:string|undefined;
  for(const [dx,dy] of points){
    const matches=boundaries.filter(b=>b.polygons.some(p=>insideRing(f.longitude+dx*lon,f.latitude+dy*lat,p[0])&&!p.slice(1).some(r=>insideRing(f.longitude+dx*lon,f.latitude+dy*lat,r))));
    if(matches.length!==1||region&&region!==matches[0].id)return undefined;
    region=matches[0].id;
  }
  return region;
}
