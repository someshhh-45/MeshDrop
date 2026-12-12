// Run with node --import tsx scripts/audit-packs.mjs [--all]
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {parseBoundaries} from '../network/geography.ts';
const assets='android/app/src/main/assets/';
const active=JSON.parse(readFileSync(assets+'routing-policy.json')).boundaryLevel;
for(const level of process.argv.includes('--all')?['ADM0','ADM1','ADM2']:[active]){
 const stem=assets+(level==='ADM1'?'boundaries':'boundaries-'+level);
 const {sha256,metadata}=JSON.parse(readFileSync(stem+'.metadata.json'));
 const raw=gunzipSync(readFileSync(stem+'.geojson.gz'),{maxOutputLength:50*1024*1024});
 if(createHash('sha256').update(raw).digest('hex')!==sha256)throw Error('Digest mismatch for '+level);
 const data=JSON.parse(raw);
 const regions=parseBoundaries(data);
 const issues=[];
 if(regions.length!==Number(metadata.admUnitCount))issues.push('Feature count differs from publisher metadata');
 if(metadata.boundaryType!==level||metadata.boundaryISO!=='IND'||!metadata.boundaryLicense||data.features.some(f=>f.properties.shapeGroup!=='IND'||f.properties.shapeType!==level))issues.push('Unexpected country, level or license');
 if(level==='ADM0'&&data.features.some(f=>f.properties.shapeISO!=='IN'&&f.properties.shapeISO!=='IND'))issues.push('Country feature has inconsistent ISO label');
 console.log({level,year:metadata.boundaryYearRepresented,features:regions.length,expected:metadata.admUnitCount,sha256,issues});
 if(issues.length)process.exitCode=1;
}
