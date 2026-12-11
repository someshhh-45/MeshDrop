// Offline deployment authority tool. Requires an independently provisioned issuer key.
import {readFileSync,writeFileSync} from 'node:fs';
import {createPrivateKey,createPublicKey,createHash,sign,randomUUID} from 'node:crypto';
const [keyPath,deviceKeyPath,issuer,role,output]=process.argv.slice(2);
if(!keyPath||!deviceKeyPath||!issuer||!role||!output)throw Error('Usage: node scripts/issue-responder.mjs issuer-private.pem device-public.pem issuer-id role output.json');
const key=createPrivateKey(readFileSync(keyPath));
if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1')throw Error('Issuer requires a P-256 EC signing key');
const publicKey=createPublicKey(readFileSync(deviceKeyPath)).export({format:'der',type:'spki'});
const now=Date.now();
const data=JSON.stringify({issuer,serial:randomUUID(),device:createHash('sha256').update(publicKey).digest('hex'),role,issued:now,expires:now+7*24*3600000});
writeFileSync(output,JSON.stringify({data,signature:sign('sha256',Buffer.from(data),key).toString('base64')},null,2),{mode:0o600,flag:'wx'});
console.log('Credential written. Verify enrollment authorization and deliver through an authenticated channel.');
