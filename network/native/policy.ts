import {createHash} from 'node:crypto';

// Git on Windows may rewrite the LF policy bundled in the APK to CRLF.
export function policyHash(bytes:Buffer){
 return createHash('sha256').update(bytes.toString('utf8').replace(/\r\n/g,'\n')).digest('hex');
}
