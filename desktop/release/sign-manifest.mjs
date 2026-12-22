import { readFile, writeFile } from 'node:fs/promises';
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import path from 'node:path';

const [, , inputPath, outputPath] = process.argv;
if (!inputPath || !outputPath) {
  throw new Error('Usage: node sign-manifest.mjs <payload.json> <signed-envelope.json>');
}

const privateKeyPem = process.env.RAYANAQUA_UPDATE_PRIVATE_KEY;
const keyId = process.env.RAYANAQUA_UPDATE_KEY_ID;
const expectedPublicKey = process.env.RAYANAQUA_UPDATE_PUBLIC_KEY;
if (!privateKeyPem || !keyId || !expectedPublicKey) {
  throw new Error('RAYANAQUA_UPDATE_PRIVATE_KEY, RAYANAQUA_UPDATE_PUBLIC_KEY and RAYANAQUA_UPDATE_KEY_ID are required.');
}
const privateKey = createPrivateKey(privateKeyPem);
const derivedPublicKey = createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
if (derivedPublicKey !== expectedPublicKey.trim()) {
  throw new Error('The release private key does not match the public key embedded in desktop builds.');
}

const source = await readFile(path.resolve(inputPath), 'utf8');
const manifest = JSON.parse(source);
const required = ['productId', 'channel', 'platform', 'version', 'available', 'artifactUrl', 'sha256', 'size', 'publishedAt', 'commitSha'];
for (const key of required) {
  if (manifest[key] === undefined || manifest[key] === null) {
    throw new Error(`The release payload is missing required field: ${key}`);
  }
}
if (manifest.productId !== 'com.rayanaqua.desktop' || manifest.platform !== 'windows-x64') {
  throw new Error('The payload is not a RayanAqua Windows x64 desktop release.');
}
if (!['preview', 'stable', 'emergency'].includes(manifest.channel)) {
  throw new Error('The release channel is invalid.');
}
if (manifest.available !== true) {
  throw new Error('Only an explicitly available release can be signed.');
}
if (!/^https:\/\/github\.com\/lwambibrayan-netizen\/rayan-aqua-tech-consultancy\/releases\/download\//.test(manifest.artifactUrl)) {
  throw new Error('The artifact URL must point to the official RayanAqua GitHub Releases repository.');
}
if (!/^[a-f0-9]{64}$/i.test(manifest.sha256) || !Number.isSafeInteger(manifest.size) || manifest.size <= 0 || manifest.size > 2_000_000_000) {
  throw new Error('The artifact checksum or size is invalid.');
}
if (!/^\d+\.\d+\.\d+$/.test(manifest.version) || !/^[a-f0-9]{40}$/i.test(manifest.commitSha)) {
  throw new Error('The version or exact commit SHA is invalid.');
}

const payload = Buffer.from(JSON.stringify(manifest), 'utf8');
const signature = sign(null, payload, privateKey);
const envelope = {
  keyId,
  payload: payload.toString('base64'),
  signature: signature.toString('base64'),
};
await writeFile(path.resolve(outputPath), JSON.stringify(envelope, null, 2) + '\n', 'utf8');
console.log(`Signed ${manifest.channel} release ${manifest.version} using key ${keyId}.`);
