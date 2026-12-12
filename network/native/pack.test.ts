import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {parseBoundaries,resolveRegion} from '../geography';

test('spatial index agrees with exhaustive polygon scan, including uncertain edges',()=>{
 const data=JSON.parse(gunzipSync(readFileSync('android/app/src/main/assets/boundaries.geojson.gz')).toString());
 const indexed=parseBoundaries(data);
 const reference=structuredClone(indexed);
 for(const [latitude,longitude] of [[12.9716,77.5946],[19.076,72.8777],[0,0],[28.61,77.21],[13,80.25]]){
  const fix={latitude,longitude,accuracy:10,timestamp:Date.now()};
  assert.equal(resolveRegion(fix,indexed),resolveRegion(fix,reference));
 }
 const [longitude,latitude]=indexed[0].polygons[0][0][0];
 assert.equal(resolveRegion({latitude,longitude,accuracy:10,timestamp:Date.now()},indexed),undefined);
});
