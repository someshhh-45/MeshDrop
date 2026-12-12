// Stationary browsers can stop emitting watch events. Ask for a new fix before
// cached accuracy decays. Preserve the provider timestamp on every response.
export function watchLocation(publish:(v:object)=>void,report:(message:string)=>void){
 const provider=navigator.geolocation;
 if(!provider)return;
 let active=true,last=0;
 const options={enableHighAccuracy:true,maximumAge:0,timeout:15000};
 const accept=(p:GeolocationPosition)=>{
  if(!active||p.timestamp<last)return;
  last=p.timestamp;
  publish({type:'location',fix:{latitude:p.coords.latitude,longitude:p.coords.longitude,accuracy:p.coords.accuracy,timestamp:p.timestamp}});
 };
 const error=(e:GeolocationPositionError)=>{
  if(!active)return;
  report(e.message);
  if(e.code===e.PERMISSION_DENIED)publish({type:'location',fix:null});
 };
 const id=provider.watchPosition(accept,error,options);
 const timer=window.setInterval(()=>{
  if(Date.now()-last>=15000)provider.getCurrentPosition(accept,error,options);
 },18000);
 return ()=>{active=false;clearInterval(timer);provider.clearWatch(id);publish({type:'location',fix:null});};
}
