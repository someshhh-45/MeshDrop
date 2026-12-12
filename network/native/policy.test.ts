import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {policyHash} from './policy';
test('Windows checkout matches Android policy digest without allowing changed routing rules',()=>{
 const lf=readFileSync('android/app/src/main/assets/routing-policy.json','utf8').replace(/\r\n/g,'\n');
 const expected=createHash('sha256').update(lf).digest('hex');
 const windows=Buffer.from(lf.replace(/\n/g,'\r\n'));
 assert.notEqual(createHash('sha256').update(windows).digest('hex'),expected);
 assert.equal(policyHash(windows),expected);
 assert.equal(policyHash(Buffer.from(lf)),expected);
 const changed=JSON.parse(lf);changed.maxHops++;
 assert.notEqual(policyHash(Buffer.from(JSON.stringify(changed,null,2)+'\n')),expected);
});
