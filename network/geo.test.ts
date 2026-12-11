import { test } from "node:test";
import assert from "node:assert/strict";
import { eligible, labLocation, nextStage, validScope, type Scope } from "./geo";
const scope: Scope = { root:"test", center:labLocation(8787)!, stage:0, kind:"request", requester:"A" };
test("initial radius allows B but not C",()=>{assert.equal(eligible(scope,labLocation(8788)),true);assert.equal(eligible(scope,labLocation(8789)),false);});
test("expansion reaches C, never region B",()=>{assert.equal(eligible({...scope,stage:1},labLocation(8789)),true);for(let stage=0;stage<4;stage++)assert.equal(eligible({...scope,stage},labLocation(8790)),false);});
test("unknown location and invalid scope fail closed",()=>{assert.equal(eligible(scope,undefined),false);assert.equal(validScope({...scope,stage:4}),false);});
test("timer respects pause and maximum",()=>{assert.equal(nextStage(0,29999,false),undefined);assert.equal(nextStage(0,30000,false),1);assert.equal(nextStage(1,120000,true),undefined);assert.equal(nextStage(3,999999,false),undefined);});
