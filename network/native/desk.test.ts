import test from 'node:test';
import assert from 'node:assert/strict';
import {rescueCases,type Observation} from './desk';
import type {Body} from './protocol';
const request:Body={version:1,kind:'request',root:'a',id:'r',origin:'sender',requester:'sender',category:'Rescue',text:'Flood',position:[12,77,9,100],region:'k',created:100,expires:500,stage:0,strictRegion:false,dataset:'d'};
const observe=(change:Partial<Body>={},copies:string[]=[]):Observation=>({body:{...request,...change},copies});
const report=(items:Observation[])=>rescueCases(items,'laptop',undefined,new Map([['k','Karnataka']]),200);
test('desk deduplicates stages and links accepted offer without exposing chat or receipts',()=>{
 const rows=report([observe({},['a']),observe({stage:1,id:'new'},['a','b']),
  observe({kind:'offer',id:'help',origin:'helper'}),
  observe({kind:'offer',id:'bad',origin:'different',category:'Other'}),
  observe({kind:'chat',origin:'hidden',text:'secret'}),
  observe({kind:'receipt',origin:'hidden',text:'secret'}),
  observe({kind:'accepted',acceptedOffer:'help'})]);
 assert.equal(rows.length,1);
 assert.equal(rows[0].copies,2);
 assert.equal(rows[0].region,'Karnataka');
 assert.equal(rows[0].status,'accepted');
 assert.deepEqual(rows[0].offers,[{peer:'helper',role:undefined,accepted:true}]);
 assert.doesNotMatch(JSON.stringify(rows),/hidden|secret/);
});
test('desk isolates requester identities and keeps resolution terminal across reorder',()=>{
 const rows=report([observe(),observe({kind:'resolved'}),observe({kind:'accepted'}),
  observe({requester:'second',origin:'second'}),observe({root:'stale',expires:150})]);
 assert.deepEqual(rows.map(row=>row.status),['open','resolved']);
 assert.equal(rows[0].requester,'second');
});
