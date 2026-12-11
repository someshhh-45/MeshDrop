import {test} from "node:test";
import assert from "node:assert/strict";
import {generateKeyPair,publicKeyToProtobuf} from "@libp2p/crypto/keys";
import {base58} from "./signatures";
import {signLocation,verifyLocation} from "./locationReport";
test("signed response rejects replay, tampering and wrong identity",async()=>{const identity=await generateKeyPair("Ed25519");const pb=publicKeyToProtobuf(identity.publicKey);const id=base58(Uint8Array.from([0,pb.length,...pb]));const fix={latitude:12,longitude:77,accuracy:10,timestamp:Date.now()};const report=await signLocation(identity,id,"nonce",fix);assert.deepEqual(await verifyLocation(report,id,"nonce"),fix);assert.equal(await verifyLocation(report,id,"other"),undefined);assert.equal(await verifyLocation(report,"other","nonce"),undefined);assert.equal(await verifyLocation({...report,fix:{...fix,latitude:13}},id,"nonce"),undefined);assert.equal(await verifyLocation(report,id,"nonce",report.issuedAt+11000),undefined);});
