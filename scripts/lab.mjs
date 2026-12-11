import { spawn } from "node:child_process";
import { resolve } from "node:path";
const children = [8787,8788,8789,8790].map(port => spawn(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), "network/peer.ts"], { env: {...process.env,MESH_LAB:"1",MESH_BRIDGE_PORT:String(port)}, stdio:"inherit" }));
let stopping=false;
function stop(){if(stopping)return;stopping=true;children.forEach(c=>c.kill());}
process.on("SIGINT",stop);process.on("SIGTERM",stop);
children.forEach(c=>{c.on("error",e=>{console.error(e);process.exitCode=1;stop();});c.on("exit",code=>{if(!stopping){process.exitCode=code||1;stop();}});});
