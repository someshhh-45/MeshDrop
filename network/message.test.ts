import test from 'node:test';
import assert from 'node:assert/strict';
import {validEnvelope} from './message';
test('reject future, reversed, and unbounded message lifetimes',()=>{
 const now=Date.now(); const m={id:'id',origin:'peer',sender:'sender',text:'help',timestamp:now,expiresAt:now+60000,maxHops:2,hop:0,priority:'sos',group:'general'};
 assert.equal(validEnvelope(m),true);
 assert.equal(validEnvelope({...m,timestamp:now+10000}),false);
 assert.equal(validEnvelope({...m,timestamp:now+1000,expiresAt:now+500}),false);
 assert.equal(validEnvelope({...m,timestamp:now-1800000}),false);
});
