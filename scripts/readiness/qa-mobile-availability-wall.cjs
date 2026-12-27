'use strict';

const { crc32, deflateSync } = require('node:zlib');

function chunk(type, data = Buffer.alloc(0)) {
  const block = Buffer.alloc(data.length + 12);
  block.writeUInt32BE(data.length);
  block.write(type, 4, 'ascii');
  data.copy(block, 8);
  block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4);
  return block;
}

// Running-bond brickwork generated from scratch. No source file, text,
// camera metadata, network, randomness from the host or intentional damage.
function masonryPng() {
  const width = 720;
  const height = 512;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2; // Truecolour RGB
  const pixels = Buffer.alloc(height * (1 + width * 3));
  let seed = 924;
  let offset = 0;
  for (let y = 0; y < height; y++) {
    offset++; // No scanline filter
    for (let x = 0; x < width; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const grain = (seed >>> 27) - 16;
      const v = y + 13 + Math.sin(x / 23);
      const row = Math.floor(v / 64);
      const u = x + 17 + (row % 2) * 74 + Math.sin(y / 9);
      const edge = Math.min(v % 64, 64 - (v % 64), u % 148, 148 - (u % 148));
      const shade = (row * 17 + Math.floor(u / 148) * 23) % 39;
      const mortar = edge + grain / 24 < 3.5;
      const tone =
        grain +
        (mortar
          ? 0
          : shade - 19 + 6 * Math.sin(x / 19 + y / 7) + (edge < 5 ? 13 : 0));
      pixels[offset++] = (mortar ? 181 : 166) + tone;
      pixels[offset++] = (mortar ? 174 : 83) + tone;
      pixels[offset++] = (mortar ? 156 : 51) + tone;
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND'),
  ]);
}

module.exports = { masonryPng };
