/* ============================================================
 * 00-core.js —— 基础工具：版本、存储、提示、压缩、下载
 * ============================================================ */
'use strict';

const APP_VERSION = '__VERSION__';
const APP_BUILD = '__BUILD__';

/* ---------- 本地存储（带命名空间与降级） ---------- */
const Store = {
  ns: 'exampwa:',
  mem: {},
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(this.ns + key);
      if (raw == null) return fallback;
      return JSON.parse(raw);
    } catch (e) {
      return key in this.mem ? this.mem[key] : fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(this.ns + key, JSON.stringify(value));
      return true;
    } catch (e) {
      this.mem[key] = value;
      if (e && e.name === 'QuotaExceededError') {
        // 空间不足：清掉最旧的补全缓存再试一次
        try { Store.clearEnrichCache(); } catch (e2) { /* ignore */ }
        try { localStorage.setItem(this.ns + key, JSON.stringify(value)); return true; } catch (e3) { return false; }
      }
      return false;
    }
  },
  del(key) {
    try { localStorage.removeItem(this.ns + key); } catch (e) { /* ignore */ }
    delete this.mem[key];
  },
  clearEnrichCache() {
    const dead = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf(this.ns + 'enr:') === 0) dead.push(k);
    }
    dead.forEach((k) => localStorage.removeItem(k));
    return dead.length;
  },
  caches() {
    let n = 0;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        if (localStorage.key(i).indexOf(this.ns) === 0) n++;
      }
    } catch (e) { /* ignore */ }
    return n;
  },
};

const Settings = {
  defaults: {
    provider: 'zhipu',
    apiKey: '',
    model: 'glm-4.7-flash',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    minFreq: 3,
    includeFullVocab: true,
    sectionDigest: true,
    imageDetail: 'high',
    pdfMaxPages: 16,
  },
  load() {
    return Object.assign({}, this.defaults, Store.get('settings', {}) || {});
  },
  save(patch) {
    const next = Object.assign(this.load(), patch);
    Store.set('settings', next);
    return next;
  },
};

/* ---------- 小工具 ---------- */
const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

function el(tag, attrs, children) {
  const node = document.createElement(tag);
  if (attrs) {
    Object.keys(attrs).forEach((k) => {
      const v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'html') node.innerHTML = v;
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2).toLowerCase(), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
  }
  (children || []).forEach((c) => {
    if (c == null) return;
    node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
  });
  return node;
}

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function pad2(n) { return n < 10 ? '0' + n : String(n); }

function stamp(d) {
  const t = d || new Date();
  return t.getFullYear() + pad2(t.getMonth() + 1) + pad2(t.getDate()) + '_' +
    pad2(t.getHours()) + pad2(t.getMinutes()) + pad2(t.getSeconds());
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/* ---------- 轻提示 ---------- */
let toastTimer = null;
function toast(msg, kind) {
  const box = $('#toast');
  if (!box) return;
  box.textContent = msg;
  box.className = 'toast show' + (kind ? ' ' + kind : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.className = 'toast'; }, kind === 'err' ? 5200 : 2600);
}

/* ---------- 文件下载（iOS 会调起“存储到文件”） ---------- */
function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 4000);
}

/* ---------- CRC32 / DEFLATE（用于生成 .docx） ---------- */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const enc = new TextEncoder();

async function deflateRaw(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const stream = new Blob([bytes]).stream().pipeThrough(cs);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch (e) {
    return null;
  }
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') throw new Error('当前浏览器版本过低，无法解析 docx');
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * 生成 zip（供 .docx 使用）。files: [{name, data: Uint8Array}]
 */
async function makeZip(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  const now = new Date();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const raw = f.data;
    const crc = crc32(raw);
    let payload = raw;
    let method = 0;
    const packed = await deflateRaw(raw);
    if (packed && packed.length < raw.length) { payload = packed; method = 8; }

    const local = new Uint8Array(30 + nameBytes.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0x0800, true); // UTF-8 文件名
    dv.setUint16(8, method, true);
    dv.setUint16(10, dosTime, true);
    dv.setUint16(12, dosDate, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, payload.length, true);
    dv.setUint32(22, raw.length, true);
    dv.setUint16(26, nameBytes.length, true);
    dv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    chunks.push(local, payload);

    const cen = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cen.set(nameBytes, 46);
    central.push(cen);

    offset += local.length + payload.length;
  }

  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob([...chunks, ...central, end], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}
