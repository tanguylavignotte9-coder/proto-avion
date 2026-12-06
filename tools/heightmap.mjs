// Outil de dev : rend la carte de hauteurs en PNG (node tools/heightmap.mjs out.png [res])
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { rawHeight, heightAt, WORLD_HALF } from '../src/world/heightfield.js';

const out = process.argv[2] || 'heightmap.png';
const N = +(process.argv[3] || 400);
const useFlat = process.argv[4] === 'flat';
if (useFlat) await import('../src/world/airports-data.js').then((m) => m.registerAirportZones());

const px = Buffer.alloc(N * (N * 3 + 1));
let maxH = -1e9, minH = 1e9;
for (let j = 0; j < N; j++) {
  px[j * (N * 3 + 1)] = 0;
  for (let i = 0; i < N; i++) {
    const x = -WORLD_HALF + ((i + 0.5) / N) * 2 * WORLD_HALF;
    const z = -WORLD_HALF + ((j + 0.5) / N) * 2 * WORLD_HALF;
    const h = useFlat ? heightAt(x, z) : rawHeight(x, z);
    maxH = Math.max(maxH, h); minH = Math.min(minH, h);
    let r, g, b;
    if (h < 0) { r = 30; g = 70; b = 140; }
    else if (h < 300) { r = 60 + h * 0.2; g = 140; b = 60; }
    else if (h < 1000) { const t = (h - 300) / 700; r = 120 + t * 60; g = 140 - t * 40; b = 60 + t * 30; }
    else { const t = Math.min(1, (h - 1000) / 1500); r = 180 + t * 75; g = 100 + t * 155; b = 90 + t * 165; }
    // lignes tous les 4096 m
    if (Math.abs(((x + WORLD_HALF) % 4096)) < 2 * WORLD_HALF / N || Math.abs(((z + WORLD_HALF) % 4096)) < 2 * WORLD_HALF / N) { r *= 0.7; g *= 0.7; b *= 0.7; }
    const o = j * (N * 3 + 1) + 1 + i * 3;
    px[o] = r; px[o + 1] = g; px[o + 2] = b;
  }
}
console.log('min', minH.toFixed(0), 'max', maxH.toFixed(0));

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 2;
writeFileSync(out, Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', ihdr), chunk('IDAT', deflateSync(px)), chunk('IEND', Buffer.alloc(0)),
]));
console.log('écrit', out);
