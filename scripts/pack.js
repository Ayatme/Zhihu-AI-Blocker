#!/usr/bin/env node
/**
 * 把扩展运行时文件打成 Release 压缩包：node scripts/pack.js
 * 零依赖（Node 18+），自动读取 manifest.json 的 version，输出到 dist/。
 *
 * 约定：压缩包根目录直接是 manifest.json，不套外层文件夹，
 * 解压后即可在 chrome://extensions「加载已解压的扩展程序」选择该目录。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const VERSION = manifest.version;
const OUT_DIR = path.join(ROOT, 'dist');
const OUT_FILE = path.join(OUT_DIR, 'zhihu-ai-blocker-v' + VERSION + '.zip');

const INCLUDE_FILES = ['manifest.json', 'LICENSE', 'README.md'];
const INCLUDE_DIRS = ['src', 'assets'];
const SKIP_NAMES = new Set(['.DS_Store', 'Thumbs.db']);

function collectFiles() {
  const files = [];
  for (const rel of INCLUDE_FILES) {
    if (!fs.existsSync(path.join(ROOT, rel))) throw new Error('缺少文件：' + rel);
    files.push(rel);
  }
  for (const dir of INCLUDE_DIRS) {
    const walk = (relDir) => {
      for (const name of fs.readdirSync(path.join(ROOT, relDir)).sort()) {
        if (SKIP_NAMES.has(name)) continue;
        const rel = relDir + '/' + name;
        const stat = fs.statSync(path.join(ROOT, rel));
        if (stat.isDirectory()) walk(rel);
        else if (stat.isFile()) files.push(rel);
      }
    };
    walk(dir);
  }
  return files;
}

// ---------- 最小 ZIP 写入器（仅 store / deflate，UTF-8 文件名） ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xffff,
    date: (((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff
  };
}

function buildZip(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const rel of files) {
    const abs = path.join(ROOT, rel);
    const data = fs.readFileSync(abs);
    const name = Buffer.from(rel, 'utf8');
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = deflated.length < data.length;
    const body = useDeflate ? deflated : data;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(data);
    const { time, date } = dosDateTime(fs.statSync(abs).mtime);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed to extract
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28); // extra length
    localParts.push(local, name, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4); // made by UNIX, v3.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30); // extra
    central.writeUInt16LE(0, 32); // comment
    central.writeUInt16LE(0, 34); // disk number
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external attrs: rw-r--r--
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);

    offset += 30 + name.length + body.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

const files = collectFiles();
const zip = buildZip(files);
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT_FILE, zip);

console.log('已生成 ' + path.relative(ROOT, OUT_FILE).replace(/\\/g, '/') +
  '（' + (zip.length / 1024).toFixed(1) + ' KB，' + files.length + ' 个文件）');
for (const f of files) console.log('  + ' + f);
