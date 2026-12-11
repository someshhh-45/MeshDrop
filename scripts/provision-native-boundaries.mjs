// Run before offline deployment. Publisher datasets still need geographical/legal review.
import {mkdir,writeFile,rename} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
const level=process.argv[2]??'ADM1';const country=process.argv[3]??'IND';
if(!['ADM0','ADM1','ADM2'].includes(level)||!/^[A-Z]{3}$/.test(country))throw Error('Usage: node scripts/provision-native-boundaries.mjs ADM0|ADM1|ADM2 ISO3');
const source=`https://www.geoboundaries.org/api/current/gbOpen/${country}/${level}/`;
async function fetchChecked(url){const r=await fetch(url,{signal:AbortSignal.timeout(120000)});if(!r.ok)throw Error(`Download failed ${r.status}`);return r;}
const metadata=await(await fetchChecked(source)).json();
if(metadata.boundaryISO!==country||metadata.boundaryType!==level||!metadata.boundaryLicense||typeof metadata.simplifiedGeometryGeoJSON!=='string'||!metadata.simplifiedGeometryGeoJSON.startsWith('https://www.geoboundaries.org/'))throw Error('Unexpected publisher metadata');
const raw=Buffer.from(await(await fetchChecked(metadata.simplifiedGeometryGeoJSON)).arrayBuffer());
if(raw.length>50*1024*1024)throw Error('Dataset exceeds provisioned size limit');
const json=JSON.parse(raw);if(json.type!=='FeatureCollection'||!Array.isArray(json.features)||!json.features.length)throw Error('Invalid GeoJSON');
const directory='android/app/src/main/assets';await mkdir(directory,{recursive:true});
const stem=level==='ADM1'?'boundaries':`boundaries-${level}`;
await writeFile(`${directory}/${stem}.geojson.gz.tmp`,gzipSync(raw));
await rename(`${directory}/${stem}.geojson.gz.tmp`,`${directory}/${stem}.geojson.gz`);
await writeFile(`${directory}/${stem}.metadata.json`,JSON.stringify({source,metadata,download:metadata.simplifiedGeometryGeoJSON,geometry:'publisher simplified geometry; requires deployment review',sha256:createHash('sha256').update(raw).digest('hex')},null,2)+'\n');
console.log(`Provisioned ${country} ${level}; license: ${metadata.boundaryLicense}. Review metadata before release.`);
