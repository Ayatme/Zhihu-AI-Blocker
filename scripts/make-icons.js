/**
 * 生成扩展图标：知乎蓝圆角底 + 白色回答气泡 + 被珊瑚红斜杠划掉的「AI」。
 * 零第三方依赖，纯 Node 光栅化（8×8 超采样）。
 * 用法：node scripts/make-icons.js
 *
 * 设计说明：
 * - 白色气泡取自知乎 App 图标里的「口」形对话气泡，代表知乎回答；
 * - 气泡里镂空出蓝色「AI」，代表 AI 生成内容；
 * - 珊瑚红斜杠从右上角贯穿到左下角，代表屏蔽；白色描边让斜杠经过蓝色底和「AI」时仍然清晰。
 *   斜杠会被圆角底的轮廓裁切，形成一条贯穿整个图标的「封条」。
 * - 16px 使用单独的小尺寸切版：底更满、字更粗、斜杠更宽，避免缩到 16px 时糊成一团。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT_DIR = path.join(__dirname, '..', 'assets');
const BLUE = [11, 124, 255]; // #0B7CFF 知乎蓝
const WHITE = [255, 255, 255]; // #FFFFFF
const CORAL = [255, 75, 62]; // #FF4B3E 屏蔽红
const SS = 8; // 每像素 8×8 超采样

// 标准版（48px / 128px）：几何坐标基于 256×256 画布，与 assets/logo.svg 一致。
const REGULAR = {
  tile: { x: 8, y: 8, w: 240, h: 240, r: 56 },
  bubble: { x: 46, y: 22, w: 164, h: 170, r: 46 },
  tail: [[102, 190], [98, 228], [134, 192]],
  aOuter: [[80, 60], [97, 60], [117, 122], [100, 122], [96, 108], [83, 108], [79, 122], [62, 122]],
  aHole: [[88, 78], [82, 98], [94, 98]],
  iRect: { x: 126, y: 60, w: 18, h: 62 },
  slash: { ax: 238, ay: 18, bx: 18, by: 238, r: 11, halo: 15 }
};

// 小尺寸切版（16px）：与 assets/logo-small.svg 一致。
const SMALL = {
  tile: { x: 6, y: 6, w: 244, h: 244, r: 56 },
  bubble: { x: 38, y: 14, w: 180, h: 184, r: 50 },
  tail: [[98, 196], [92, 236], [134, 198]],
  aOuter: [[76, 50], [96, 50], [119, 124], [99, 124], [94, 108], [78, 108], [73, 124], [54, 124]],
  aHole: [[86, 70], [79, 92], [93, 92]],
  iRect: { x: 126, y: 50, w: 22, h: 74 },
  slash: { ax: 234, ay: 22, bx: 22, by: 234, r: 14, halo: 20 }
};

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

// ---------- 基础几何判定 ----------

function inRoundedRect(x, y, r) {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const dx = Math.max(Math.abs(x - cx) - (r.w / 2 - r.r), 0);
  const dy = Math.max(Math.abs(y - cy) - (r.h / 2 - r.r), 0);
  return dx * dx + dy * dy <= r.r * r.r;
}

function inRect(x, y, r) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function inPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1];
    const xj = pts[j][0], yj = pts[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inTriangle(x, y, t) {
  const [a, b, c] = t;
  const s1 = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  const s2 = (c[0] - b[0]) * (y - b[1]) - (c[1] - b[1]) * (x - b[0]);
  const s3 = (a[0] - c[0]) * (y - c[1]) - (a[1] - c[1]) * (x - c[0]);
  const hasNeg = s1 < 0 || s2 < 0 || s3 < 0;
  const hasPos = s1 > 0 || s2 > 0 || s3 > 0;
  return !(hasNeg && hasPos);
}

function distToSegment(x, y, s) {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const len2 = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / len2));
  const px = s.ax + t * dx;
  const py = s.ay + t * dy;
  return Math.hypot(x - px, y - py);
}

/** 返回画布坐标 (x, y) 处的颜色数组；null 表示透明。 */
function colorAt(x, y, g) {
  if (!inRoundedRect(x, y, g.tile)) return null;

  let color = BLUE;
  const inBubble = inRoundedRect(x, y, g.bubble) || inTriangle(x, y, g.tail);
  if (inBubble) {
    const inA = inPolygon(x, y, g.aOuter) && !inTriangle(x, y, g.aHole);
    const inI = inRect(x, y, g.iRect);
    color = inA || inI ? BLUE : WHITE;
  }

  const d = distToSegment(x, y, g.slash);
  if (d <= g.slash.halo) color = WHITE; // 白色描边：斜杠压过蓝色 AI 时留出呼吸缝
  if (d <= g.slash.r) color = CORAL;
  return color;
}

function render(size, geom) {
  const out = Buffer.alloc(size * size * 4);
  const n = SS * SS;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let sr = 0, sg = 0, sb = 0, cover = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = ((px + (sx + 0.5) / SS) / size) * 256;
          const y = ((py + (sy + 0.5) / SS) / size) * 256;
          const c = colorAt(x, y, geom);
          if (c) {
            sr += c[0]; sg += c[1]; sb += c[2]; cover++;
          }
        }
      }
      const i = (py * size + px) * 4;
      if (cover > 0) {
        out[i] = Math.round(sr / cover);
        out[i + 1] = Math.round(sg / cover);
        out[i + 2] = Math.round(sb / cover);
        out[i + 3] = Math.round((cover / n) * 255);
      }
    }
  }
  return out;
}

if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true });
for (const size of [16, 48, 128]) {
  const geom = size === 16 ? SMALL : REGULAR;
  const png = encodePng(size, size, render(size, geom));
  const file = path.join(OUT_DIR, `icon${size}.png`);
  fs.writeFileSync(file, png);
  console.log('wrote', file, png.length, 'bytes', size === 16 ? '(small cut)' : '');
}
