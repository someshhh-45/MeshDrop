import {test} from "node:test";
import assert from "node:assert/strict";
import {cachedFix,fallbackHops} from "./locationConfidence";
test("cached evidence grows uncertainty and expires",()=>{const f={latitude:12,longitude:77,accuracy:10,timestamp:1000};assert.equal(cachedFix(f,11000)?.accuracy,10);assert.equal(cachedFix(f,21000)?.accuracy,40);assert.equal(cachedFix(f,50000),undefined);assert.equal(cachedFix(f,100000),undefined);assert.equal(fallbackHops(),2);});
