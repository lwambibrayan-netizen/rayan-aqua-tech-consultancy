import { readFile, writeFile } from 'node:fs/promises';
import { createPrivateKey, createPublicKey, sign } from 'node:crypto';
import path from 'node:path';

const [, , inputPath, outputPath] = process.argv;
if (!inputPath || !outputPath) throw new Error('Usage: node sign-manifest.mjs <payload.json> <signed-envelope.json>');

const privateKeyPem = process.env.RAYANAQUA_UPDATE_PRIVATE_KEY;
const keyId = process.env.RAYANAQUA_UPDATE_KEY_ID;
const expectedPublicKey = process.env.RAYANAQUA_UPDATE_PUBLIC_KEY;
if (!privateKeyPem || !keyId || !expectedPublicKey) throw new Error('Release signing keys are required.');
const privateKey = createPrivateKey(privateKeyPem);
const derivedPublicKey = createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64');
if (derivedPublicKey !== expectedPublicKey.trim()) throw new Error('The release private key does not match the public key embedded in desktop builds.');

const manifest = JSON.parse(await readFile(path.resolve(inputPath), 'utf8'));
const required = ['productId', 'channel', 'platform', 'version', 'available', 'artifactChunks', 'sha256', 'size', 'publishedAt', 'commitSha'];
for (const key of required) if (manifest[key] === undefined || manifest[key] === null) throw new Error(`Missing release field: ${key}`);
if (manifest.productId !== 'com.rayanaqua.desktop' || manifest.platform !== 'windows-x64') throw new Error('Not a RayanAqua Windows x64 release.');
if (!['preview', 'stable', 'emergency'].includes(manifest.channel) || manifest.available !== true) throw new Error('Invalid release channel or availability.');
if (!/^\d+\.\d+\.\d+$/.test(manifest.version) || !/^[a-f0-9]{40}$/i.test(manifest.commitSha)) throw new Error('Invalid version or commit SHA.');
if (!/^[a-f0-9]{64}$/i.test(manifest.sha256) || !Number.isSafeInteger(manifest.size) || manifest.size <= 0 || manifest.size > 8_000_000_000) throw new Error('Invalid full-package digest or size.');
if (!Array.isArray(manifest.artifactChunks) || manifest.artifactChunks.length < 2 || manifest.artifactChunks.length > 32) throw new Error('The release must contain 2–32 independently downloadable chunks.');
let total = 0;
for (const [index, chunk] of manifest.artifactChunks.entries()) {
  if (!/^https:\/\/github\.com\/lwambibrayan-netizen\/rayan-aqua-tech-consultancy\/releases\/download\//.test(chunk.url)
    || !/^[a-f0-9]{64}$/i.test(chunk.sha256) || !Number.isSafeInteger(chunk.size) || chunk.size <= 0 || chunk.size > 1_000_000_000) {
    throw new Error(`Invalid release chunk ${index + 1}.`);
  }
  total += chunk.size;
}
if (total !== manifest.size) throw new Error('Chunk sizes do not add up to the declared package size.');
const payload = Buffer.from(JSON.stringify(manifest), 'utf8');
const envelope = { keyId, payload: payload.toString('base64'), signature: sign(null, payload, privateKey).toString('base64') };
await writeFile(path.resolve(outputPath), JSON.stringify(envelope, null, 2) + '\n', 'utf8');
console.log(`Signed ${manifest.channel} release ${manifest.version} with ${manifest.artifactChunks.length} chunks.`);
