/**
 * 生成扩展图标（蓝底 + 白色禁止符号），无第三方依赖。
 * 用法：node scripts/make-icons.js
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT_DIR = path.join(__dirname, '..', 'assets');
const BG = [29, 111, 224]; // #1D6FE0
const FG = [255, 255, 255];
const SS = 4; // 超采样倍数

function crcTable() {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
}
const CRC_TABLE = crcTable();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

/** 点 (x, y) 是否在圆角矩形内 */
function inRoundedRect(x, y, half, radius) {
  const dx = Math.max(Math.abs(x) - (half - radius), 0);
  const dy = Math.max(Math.abs(y) - (half - radius), 0);
  return dx * dx + dy * dy <= radius * radius;
}

/** 返回点 (x, y) 的颜色（归一化坐标 -1..1），null 表示透明 */
function sample(x, y) {
  const pad = 0.94;
  if (!inRoundedRect(x, y, pad, 0.34)) return null;

  const R = 0.5;
  const t = 0.13; // 线宽（相对半径 1 的坐标系）
  const r = Math.sqrt(x * x + y * y);
  const ring = r <= R + t / 2 && r >= R - t / 2;

  // 禁止斜线：过圆心、方向 (1,1) 的线段，限制在半径 R 内
  const along = (x + y) / Math.SQRT2;
  const perp = Math.abs(x - y) / Math.SQRT2;
  const slash = Math.abs(along) <= R && perp <= t / 2;

  if (ring || slash) return FG;
  return BG;
}

function render(size) {
  const W = size * SS;
  const out = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((px + (sx + 0.5) / SS) / size) * 2 - 1;
          const y = ((py + (sy + 0.5) / SS) / size) * 2 - 1;
          const c = sample(x, y);
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            a += 255;
          }
        }
      }
      const n = SS * SS;
      const i = (py * size + px) * 4;
      const aFrac = a / 255 / n;
      if (aFrac > 0) {
        out[i] = Math.round(r / n / aFrac);
        out[i + 1] = Math.round(g / n / aFrac);
        out[i + 2] = Math.round(b / n / aFrac);
        out[i + 3] = Math.round(aFrac * 255);
      }
    }
  }
  return out;
}

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
for (const size of [16, 48, 128]) {
  const png = encodePng(size, size, render(size));
  const file = path.join(OUT_DIR, `icon${size}.png`);
  fs.writeFileSync(file, png);
  console.log('wrote', file, png.length, 'bytes');
}
