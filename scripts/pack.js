#!/usr/bin/env node
/**
 * 把扩展运行时文件打成 Release 压缩包：node scripts/pack.js
 * 零依赖（Node 18+），自动读取 manifest.json 的 version，输出到 dist/。
 *
 * 同一份压缩包同时用于：
 * - Chrome 121+：unzip 后到 chrome://extensions「加载已解压的扩展程序」选择该目录（用 background.service_worker）
 * - Firefox 140+：unzip 后在 about:debugging「临时载入附加组件」选择 manifest.json，或上传到 AMO 签名（用 background.scripts 事件页）
 * 打包前会校验跨浏览器 manifest 的关键字段，防止只改了一边。
 *
 * 约定：压缩包根目录直接是 manifest.json，不套外层文件夹。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const VERSION = manifest.version;
const OUT_DIR = path.join(ROOT, 'dist');
const OUT_FILE = path.join(OUT_DIR, 'zhihu-ai-blocker-v' + VERSION + '.zip');

const INCLUDE_FILES = ['manifest.json', 'LICENSE', 'README.md', 'docs/FIREFOX.md'];
const INCLUDE_DIRS = ['src', 'assets'];
const SKIP_NAMES = new Set(['.DS_Store', 'Thumbs.db']);

/**
 * 跨浏览器 manifest 校验（Chrome 121+ / Firefox 140+ 共用一个 manifest）。
 * 思路参考 MDN「Cross-browser Manifest V3 background scripts」：
 * 同时写 service_worker 与 scripts，Chrome 用前者、Firefox 用后者。
 */
function validateManifest(m) {
  const errors = [];
  const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

  if (m.manifest_version !== 3) errors.push('manifest_version 必须是 3');

  const bg = m.background || {};
  if (!bg.service_worker) errors.push('缺少 background.service_worker（Chrome 需要）');
  if (!Array.isArray(bg.scripts) || !bg.service_worker || bg.scripts.indexOf(bg.service_worker) === -1) {
    errors.push('background.scripts 必须包含与 background.service_worker 相同的后台脚本（Firefox 事件页需要）');
  }
  const chromeMin = parseInt(String(m.minimum_chrome_version || '0'), 10);
  if (!(chromeMin >= 121)) {
    errors.push('minimum_chrome_version 需 >= 121：Chrome 121 起才会忽略 MV3 里的 background.scripts');
  }

  const gecko = m.browser_specific_settings && m.browser_specific_settings.gecko;
  if (!gecko) {
    errors.push('缺少 browser_specific_settings.gecko（Firefox 签名、storage.sync 与 AMO 上架需要）');
  } else {
    if (!/^[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+$/.test(String(gecko.id || ''))) {
      errors.push('browser_specific_settings.gecko.id 格式应形如 name@domain');
    }
    if (!gecko.strict_min_version) errors.push('缺少 browser_specific_settings.gecko.strict_min_version');
    const declared = gecko.data_collection_permissions && gecko.data_collection_permissions.required;
    if (!Array.isArray(declared) || declared.indexOf('none') === -1) {
      errors.push('browser_specific_settings.gecko.data_collection_permissions.required 需包含 "none"（AMO 新提交必填）');
    }
  }

  // manifest 引用的运行时文件必须存在
  const refs = []
    .concat(bg.service_worker ? [bg.service_worker] : [])
    .concat(bg.scripts || [])
    .concat(Object.values(m.icons || {}))
    .concat(m.action && m.action.default_icon ? Object.values(m.action.default_icon) : [])
    .concat(m.action && m.action.default_popup ? [m.action.default_popup] : [])
    .concat(m.options_ui && m.options_ui.page ? [m.options_ui.page] : []);
  for (const cs of m.content_scripts || []) refs.push(...(cs.js || []), ...(cs.css || []));
  for (const rel of Array.from(new Set(refs))) {
    if (!exists(rel)) errors.push('manifest 引用的文件不存在：' + rel);
  }
  return errors;
}

const manifestErrors = validateManifest(manifest);
if (manifestErrors.length) {
  console.error('manifest 校验失败：');
  for (const e of manifestErrors) console.error('  - ' + e);
  process.exit(1);
}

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
console.log('同一份 zip 可用于 Chrome 121+（加载已解压）与 Firefox 140+（about:debugging 临时加载 / 上传 AMO）');
for (const f of files) console.log('  + ' + f);
