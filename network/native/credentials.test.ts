import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {signed} from './protocol';
import {verifiedRole} from './credentials';
test('offline role verification requires a matching device, issuer, role and fresh revocations',()=>{
 const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const publicKey=pair.publicKey.export({type:'spki',format:'der'}).toString('base64');
 const now=Date.now(),root={id:'test',name:'Test issuer',publicKey,roles:['helper'],revoked:[],revocationsUpdated:now};
 const c=signed({device:'fixture',issuer:'test',serial:'123',role:'helper',issued:now,expires:now+60000},pair.privateKey,publicKey);
 assert.equal(verifiedRole([root],c,'fixture',now),'Test issuer · helper');
 assert.equal(verifiedRole([],c,'fixture',now),undefined);
 assert.equal(verifiedRole([root],c,'different',now),undefined);
 assert.equal(verifiedRole([root],c,'fixture',now+60000),undefined);
 for(const change of [{roles:[]},{revoked:['123']},{revocationsUpdated:now-8*86400000}]){
  assert.equal(verifiedRole([{...root,...change}],c,'fixture',now),undefined);
 }
 assert.equal(verifiedRole([root],{...c,signature:'AA=='},'fixture',now),undefined);
});
