import {mkdir,writeFile,rename} from "node:fs/promises";
import {createHash} from "node:crypto";
const source="https://www.geoboundaries.org/api/current/gbOpen/IND/ADM1/";
async function get(url){const response=await fetch(url,{signal:AbortSignal.timeout(120000)});if(!response.ok)throw Error("Download failed: "+response.status);return response;}
const metadata=await (await get(source)).json();
if(metadata.boundaryISO!=="IND"||metadata.boundaryType!=="ADM1"||typeof metadata.gjDownloadURL!=="string"||!metadata.gjDownloadURL.startsWith("https://")||!metadata.boundaryLicense)throw Error("Unexpected dataset metadata");
const bytes=Buffer.from(await (await get(metadata.gjDownloadURL)).arrayBuffer());
const data=JSON.parse(bytes.toString("utf8"));
if(data.type!=="FeatureCollection"||!Array.isArray(data.features)||!data.features.length)throw Error("Invalid dataset");
await mkdir("data",{recursive:true});
await writeFile("data/india-adm1.geojson.tmp",bytes);
await rename("data/india-adm1.geojson.tmp","data/india-adm1.geojson");
await writeFile("data/india-adm1.metadata.json",JSON.stringify({source,metadata,sha256:createHash("sha256").update(bytes).digest("hex")},null,2));
console.log("Installed state boundaries. Review source license and use identical dataset on every peer.");
