/* ============================================================
 * 10-docx.js —— 文件读取：docx(zip+xml)、txt、图片压缩
 * ============================================================ */
'use strict';

/** 在 zip 中定位并解压指定条目（支持 store 与 deflate） */
async function extractZipEntry(buf, targetName) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // 1) 从尾部找 End of Central Directory
  let eocd = -1;
  const minPos = Math.max(0, buf.length - 66000);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是有效的 docx（zip 结构缺失）');

  const count = dv.getUint16(eocd + 10, true);
  let ptr = dv.getUint32(eocd + 16, true);
  const decoder = new TextDecoder('utf-8');

  for (let i = 0; i < count; i++) {
    if (dv.getUint32(ptr, true) !== 0x02014b50) break;
    const method = dv.getUint16(ptr + 10, true);
    const compSize = dv.getUint32(ptr + 20, true);
    const nameLen = dv.getUint16(ptr + 28, true);
    const extraLen = dv.getUint16(ptr + 30, true);
    const commentLen = dv.getUint16(ptr + 32, true);
    const localOff = dv.getUint32(ptr + 42, true);
    const name = decoder.decode(buf.subarray(ptr + 46, ptr + 46 + nameLen));

    if (name === targetName) {
      if (dv.getUint32(localOff, true) !== 0x04034b50) throw new Error('docx 内部结构损坏');
      const lNameLen = dv.getUint16(localOff + 26, true);
      const lExtraLen = dv.getUint16(localOff + 28, true);
      const start = localOff + 30 + lNameLen + lExtraLen;
      const data = buf.subarray(start, start + compSize);
      if (method === 0) return decoder.decode(data);
      if (method === 8) return decoder.decode(await inflateRaw(data));
      throw new Error('不支持的 docx 压缩方式: ' + method);
    }
    ptr += 46 + nameLen + extraLen + commentLen;
  }
  throw new Error('docx 中没有找到 word/document.xml');
}

/** w:p / w:tab / w:br 转纯文本 */
function paraText(p) {
  let out = '';
  const walk = (node) => {
    for (const child of node.children) {
      const ln = child.localName;
      if (ln === 't') out += child.textContent;
      else if (ln === 'tab') out += '    ';
      else if (ln === 'br' || ln === 'cr') out += '\n';
      else if (ln === 'noBreakHyphen') out += '-';
      else walk(child);
    }
  };
  walk(p);
  return out;
}

function tableRows(tbl) {
  const rows = [];
  for (const tr of tbl.children) {
    if (tr.localName !== 'tr') continue;
    const cells = [];
    for (const tc of tr.children) {
      if (tc.localName !== 'tc') continue;
      const parts = [];
      for (const p of tc.getElementsByTagName('*')) {
        if (p.localName === 'p') parts.push(paraText(p));
      }
      cells.push(parts.join(' ').trim());
    }
    if (cells.some(Boolean)) rows.push(cells.join(' | '));
  }
  return rows;
}

/** docx 的 document.xml → 文本（保留段落行、表格行） */
function docxXmlToText(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('docx 内容解析失败');
  const lines = [];
  const walk = (node) => {
    for (const child of node.children) {
      const ln = child.localName;
      if (ln === 'p') {
        const t = paraText(child).replace(/\s+$/g, '');
        if (t.trim()) lines.push(t);
      } else if (ln === 'tbl') {
        lines.push(...tableRows(child));
      } else if (ln === 'sectPr' || ln === 'tblPr' || ln === 'pPr') {
        // 跳过属性节点
      } else {
        walk(child);
      }
    }
  };
  walk(doc.documentElement);
  return lines.join('\n');
}

async function readDocxText(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const xml = await extractZipEntry(buf, 'word/document.xml');
  const text = docxXmlToText(xml);
  if (!text.trim()) throw new Error('这个 docx 里没有可读文字（可能是扫描图片版，请改用拍照/相册上传）');
  return text;
}

/** 图片 → JPEG dataURL（长边压缩到 maxSide，控制体积与请求时间） */
function imageToDataUrl(file, maxSide, quality) {
  const limit = maxSide || 1800;
  const q = quality || 0.86;
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, limit / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve({ dataUrl: canvas.toDataURL('image/jpeg', q), width: w, height: h });
      } catch (e) {
        reject(e);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片读取失败：' + file.name));
    };
    img.src = url;
  });
}

/** 根据扩展名分流读取 */
async function readInput(file) {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.docx')) {
    return { kind: 'text', name: file.name, text: await readDocxText(file) };
  }
  if (name.endsWith('.doc')) {
    throw new Error('老版 .doc 格式不支持，请在 Word/WPS 里「另存为 .docx」后再上传');
  }
  if (name.endsWith('.pdf')) {
    return readPdfItem(file);
  }
  if (name.endsWith('.txt') || name.endsWith('.md')) {
    return { kind: 'text', name: file.name, text: await file.text() };
  }
  if (file.type.startsWith('image/')) {
    const img = await imageToDataUrl(file);
    return { kind: 'image', name: file.name, dataUrl: img.dataUrl, width: img.width, height: img.height };
  }
  throw new Error('不支持的文件类型：' + (file.name || '未知'));
}

/* ---------------- PDF（pdf.js 懒加载） ---------------- */

let _pdfjsPromise = null;

function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (_pdfjsPromise) return _pdfjsPromise;
  _pdfjsPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = './vendor/pdf.min.js?build=' + encodeURIComponent(APP_BUILD);
    s.async = true;
    s.onload = () => {
      try {
        if (!window.pdfjsLib) throw new Error('pdf.js 未就绪');
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.js?build=' + encodeURIComponent(APP_BUILD);
        resolve(window.pdfjsLib);
      } catch (e) {
        _pdfjsPromise = null;
        reject(e);
      }
    };
    s.onerror = () => {
      _pdfjsPromise = null;
      reject(new Error('PDF 解析组件加载失败：请联网后重试一次（首次使用需要下载约 1.4MB 组件）'));
    };
    document.head.appendChild(s);
  });
  return _pdfjsPromise;
}

/** 把一页的文字按行归并 */
function pageTextLines(items) {
  const rows = [];
  items.forEach((it) => {
    const str = it && it.str;
    if (!str) return;
    const y = it.transform ? Math.round(it.transform[5] / 3) * 3 : 0;
    let row = rows.find((r) => Math.abs(r.y - y) <= 3);
    if (!row) { row = { y: y, parts: [] }; rows.push(row); }
    row.parts.push({ x: it.transform ? it.transform[4] : 0, s: str });
  });
  rows.sort((a, b) => b.y - a.y);
  return rows.map((r) => r.parts.sort((a, b) => a.x - b.x).map((p) => p.s).join('').replace(/\s+/g, ' ').trim())
    .filter(Boolean).join('\n');
}

/** 打开 PDF：抽出文字层；几乎没字就判定为扫描件 */
async function openPdf(file) {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data: data, isEvalSupported: false }).promise;
  return doc;
}

async function readPdfItem(file) {
  const doc = await openPdf(file);
  const pages = doc.numPages;
  const texts = [];
  for (let i = 1; i <= pages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    texts.push(pageTextLines(tc.items));
  }
  const text = texts.join('\n\n').trim();
  const chars = text.replace(/\s+/g, '').length;
  const scanned = chars < Math.max(160, pages * 40);
  try { doc.destroy(); } catch (e) { /* ignore */ }
  return {
    kind: 'pdf',
    name: file.name,
    pages: pages,
    text: scanned ? '' : text,
    scanned: scanned,
    chars: chars,
    file: file,
  };
}

/** 扫描版 PDF：逐页渲染成图片，交给视觉模型转写 */
async function renderPdfPages(file, maxPages, onProgress) {
  const doc = await openPdf(file);
  const total = doc.numPages;
  const limit = Math.min(total, maxPages || 16);
  const out = [];
  for (let i = 1; i <= limit; i++) {
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(2.2, 1600 / Math.max(base.width, base.height));
    const viewport = page.getViewport({ scale: scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: viewport }).promise;
    out.push({
      dataUrl: canvas.toDataURL('image/jpeg', 0.86),
      width: canvas.width,
      height: canvas.height,
      page: i,
    });
    if (onProgress) onProgress(i, limit);
  }
  try { doc.destroy(); } catch (e) { /* ignore */ }
  return { images: out, total: total, truncated: total > limit };
}
