import { generateKeyPair, publicKeyFromProtobuf, publicKeyToProtobuf } from "@libp2p/crypto/keys";
import type { Envelope } from "./message";
const encoder=new TextEncoder();
function signedBytes(m: Envelope) {
  return encoder.encode(JSON.stringify(["meshdrop-v6",m.id,m.origin,m.sender,m.text,m.timestamp,m.expiresAt,m.maxHops,m.priority,m.group,m.scope??null]));
}
export async function signEnvelope(m: Envelope, identity: Awaited<ReturnType<typeof generateKeyPair>>) {
  m.publicKey = Buffer.from(publicKeyToProtobuf(identity.publicKey)).toString("base64");
  m.signature = Buffer.from(await identity.sign(signedBytes(m))).toString("base64");
}
export async function verifyEnvelope(m: Envelope) {
  try {
    if (typeof m.publicKey !== "string" || m.publicKey.length>128 || typeof m.signature !== "string" || m.signature.length>128) return false;
    const key = publicKeyFromProtobuf(Buffer.from(m.publicKey,"base64"));
    if (key.type !== "Ed25519") return false;
    // Ed25519 peer IDs inline the protobuf public key in an identity multihash.
    const protobuf = publicKeyToProtobuf(key);
    const hash = Uint8Array.from([0,protobuf.length,...protobuf]);
    if (base58(hash) !== m.origin) return false;
    return await key.verify(signedBytes(m),Buffer.from(m.signature,"base64"));
  } catch { return false; }
}
export function base58(bytes: Uint8Array) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n=0n; for(const byte of bytes) n=(n<<8n)+BigInt(byte);
  let out=""; while(n>0n){out=alphabet[Number(n%58n)]+out;n/=58n;}
  for(const byte of bytes){if(byte!==0)break;out="1"+out;}
  return out;
}

