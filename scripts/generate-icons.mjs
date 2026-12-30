/**
 * The site's icon: the painted petal of the tree, on the black of the page. Run with: npm run icons
 * Writes src/app/{icon.png,apple-icon.png,favicon.ico}; Next links them from every page.
 */
import { writeFile } from 'node:fs/promises';
import sharp from 'sharp';

const PETAL = 'public/caida/img/tilde.webp', BLACK = '#0b0908';
/** `fill`: how much of the tile the petal takes. */
async function tile(size, fill) {
  const h = Math.round(size * fill);
  const petal = await sharp(PETAL).trim().resize({ height: h, width: h, fit: 'inside', kernel: 'lanczos3' }).toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background: BLACK } }).composite([{ input: petal, gravity: 'centre' }]).png().toBuffer();
}
await writeFile('src/app/icon.png', await tile(96, 0.86));
await writeFile('src/app/apple-icon.png', await tile(180, 0.66));
// An ICO file may hold a PNG as is: a 6-byte header, one 16-byte entry, and the image
const png = await tile(32, 0.94), head = Buffer.alloc(22);
head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
head.writeUInt8(32, 6); head.writeUInt8(32, 7);
head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12);
head.writeUInt32LE(png.length, 14); head.writeUInt32LE(22, 18);
await writeFile('src/app/favicon.ico', Buffer.concat([head, png]));
