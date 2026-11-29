const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const rootDir = path.resolve(__dirname, '..');
const buildDir = path.join(rootDir, 'build');
const outPngPath = path.join(buildDir, 'icon.png');
const outIcoPath = path.join(buildDir, 'icon.ico');

const ICON_SIZES = [16, 32, 48, 64, 128, 256];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + stride);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inDist = Math.min(Math.max(qx, qy), 0);
  return outDist + inDist - r;
}

/**
 * Renders the SingAlong rounded-square waveform app icon into an RGBA Buffer.
 */
function renderIconRgba(size) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = Math.max(0.75, size * 0.0065);

  // Normalized coordinate space: [-1, 1] with slight outer padding
  const boxHalf = 0.86;
  const boxRadius = 0.28;
  const rimThickness = Math.max(0.02, 2.2 / size);

  // 4 symmetric-style waveform bars in normalized [-1, 1] coordinates
  const bars = [
    { cx: -0.39, halfW: 0.082, halfH: 0.24 },
    { cx: -0.13, halfW: 0.082, halfH: 0.44 },
    { cx: 0.13, halfW: 0.082, halfH: 0.35 },
    { cx: 0.39, halfW: 0.082, halfH: 0.28 },
  ];

  for (let y = 0; y < size; y++) {
    const ny = ((y + 0.5) / size) * 2 - 1;
    for (let x = 0; x < size; x++) {
      const nx = ((x + 0.5) / size) * 2 - 1;
      const distBox = sdRoundedBox(nx, ny, boxHalf, boxHalf, boxRadius);
      const scaleDist = distBox * (size * 0.5);
      const outerAlpha = 1 - smoothstep(-aa, aa, scaleDist);

      if (outerAlpha <= 0.001) {
        continue;
      }

      // Subtle diagonal background gradient (#111623 -> #1b2338)
      const gradT = clamp((nx + ny + 2) * 0.25, 0, 1);
      let r = lerp(17, 27, gradT);
      let g = lerp(22, 35, gradT);
      let b = lerp(35, 56, gradT);

      // Soft ambient glow behind the waveform bars
      const radialDist = Math.hypot(nx, ny * 0.95);
      const glow = Math.exp(-radialDist * radialDist * 3.6) * 0.26;
      r = lerp(r, 98, glow);
      g = lerp(g, 134, glow);
      b = lerp(b, 235, glow);

      // Thin crisp #3b4b75 inner rim along rounded border
      const rimMask =
        (1 - smoothstep(0, aa * 1.4, Math.abs(scaleDist + rimThickness * (size * 0.5)))) * 0.85;
      if (rimMask > 0.001) {
        r = lerp(r, 59, rimMask);
        g = lerp(g, 75, rimMask);
        b = lerp(b, 117, rimMask);
      }

      // Waveform bars (#7c9cff bottom -> #a6c0ff top)
      let maxBarAlpha = 0;
      let barTopT = 0.5;
      for (const bar of bars) {
        const dBar = sdRoundedBox(nx - bar.cx, ny, bar.halfW, bar.halfH, bar.halfW);
        const barPx = dBar * (size * 0.5);
        const aBar = 1 - smoothstep(-aa, aa, barPx);
        if (aBar > maxBarAlpha) {
          maxBarAlpha = aBar;
          barTopT = clamp((bar.halfH - ny) / (2 * bar.halfH), 0, 1);
        }
      }

      if (maxBarAlpha > 0.001) {
        const br = lerp(124, 166, barTopT);
        const bg = lerp(156, 192, barTopT);
        const bb = 255;
        r = lerp(r, br, maxBarAlpha);
        g = lerp(g, bg, maxBarAlpha);
        b = lerp(b, bb, maxBarAlpha);
      }

      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(clamp(r, 0, 255));
      buf[idx + 1] = Math.round(clamp(g, 0, 255));
      buf[idx + 2] = Math.round(clamp(b, 0, 255));
      buf[idx + 3] = Math.round(clamp(outerAlpha * 255, 0, 255));
    }
  }

  return buf;
}

/**
 * Packs an array of PNG buffers into a Vista+ multi-resolution Windows .ico file.
 */
function encodeIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Icon type
  header.writeUInt16LE(frames.length, 4);

  const dirEntries = [];
  let offset = 6 + frames.length * 16;

  for (const frame of frames) {
    const entry = Buffer.alloc(16);
    entry[0] = frame.size >= 256 ? 0 : frame.size;
    entry[1] = frame.size >= 256 ? 0 : frame.size;
    entry[2] = 0; // Color palette count
    entry[3] = 0; // Reserved
    entry.writeUInt16LE(1, 4); // Color planes
    entry.writeUInt16LE(32, 6); // Bits per pixel
    entry.writeUInt32LE(frame.png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirEntries.push(entry);
    offset += frame.png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...frames.map((f) => f.png)]);
}

function main() {
  fs.mkdirSync(buildDir, { recursive: true });

  const frames = ICON_SIZES.map((size) => {
    const rgba = renderIconRgba(size);
    const png = encodePng(size, size, rgba);
    return { size, png };
  });

  const largest = frames[frames.length - 1];
  fs.writeFileSync(outPngPath, largest.png);
  fs.writeFileSync(outIcoPath, encodeIco(frames));

  console.log(`Generated app icons: ${outPngPath} and ${outIcoPath}`);
}

main();
