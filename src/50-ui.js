/* ============================================================
 * 50-ui.js —— 界面：状态机、分析流程、渲染、导出、设置
 * ============================================================ */
'use strict';

const State = {
  inputs: [],       // {kind:'text'|'image', name, text?, dataUrl?, preview?}
  analysis: null,
  report: null,
  running: false,
  tab: 'all',
  query: '',
  sort: { key: 'count', dir: -1 },
  sectionSort: { key: 'label', dir: 1 },
};

const STEPS = {
  read: '读取文件（PDF 会逐页解析）',
  ocr: '识别图片 / 扫描页文字',
  split: '切分板块、统计词频',
  words: '补全词汇信息（模型）',
  phrases: '补全短语释义（模型）',
  digest: '生成板块导读（模型）',
  build: '组装报告',
};

function go(view) {
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  $$('.navbtn').forEach((b) => b.classList.toggle('active', b.dataset.go === view));
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------------- 输入区 ---------------- */
function renderInputs() {
  const box = $('#inputList');
  box.innerHTML = '';
  if (!State.inputs.length) {
    box.appendChild(el('div', { class: 'empty', text: '还没有文件。可以上传 docx / pdf / txt，也可以直接拍照或从相册选图。' }));
    return;
  }
  State.inputs.forEach((item, i) => {
    const row = el('div', { class: 'fileitem' });
    if (item.kind === 'image') {
      row.appendChild(el('img', { class: 'thumb', src: item.preview || item.dataUrl, alt: '' }));
    } else if (item.kind === 'pdf') {
      row.appendChild(el('div', { class: 'thumb fileicon', text: 'PDF' }));
    } else {
      row.appendChild(el('div', { class: 'thumb fileicon', text: 'DOC' }));
    }
    const info = el('div', { class: 'fileinfo' });
    info.appendChild(el('div', { class: 'fname', text: item.name }));
    const bits = [];
    if (item.kind === 'image') bits.push('图片 ' + (item.width || '?') + '×' + (item.height || '?'));
    else if (item.kind === 'pdf') {
      bits.push(item.pages + ' 页');
      bits.push(item.scanned ? '扫描件，将逐页识别' : '文字版，已提取 ' + (item.chars || 0) + ' 字');
    } else {
      bits.push((item.text || '').length + ' 字符');
      if (item.text) bits.push(item.text.split(/\n/).filter(Boolean).length + ' 行');
    }
    info.appendChild(el('div', { class: 'fmeta', text: bits.join(' · ') }));
    row.appendChild(info);
    row.appendChild(el('button', {
      class: 'iconbtn', title: '移除', html: '&times;',
      onclick: () => { State.inputs.splice(i, 1); renderInputs(); renderPreview(); },
    }));
    box.appendChild(row);
  });
}

function renderPreview() {
  const wrap = $('#previewWrap');
  const texts = State.inputs.filter((x) => (x.kind === 'text' || x.kind === 'pdf') && x.text);
  if (!texts.length) { wrap.style.display = 'none'; wrap.innerHTML = ''; return; }
  wrap.style.display = 'block';
  wrap.innerHTML = '';
  texts.forEach((item, idx) => {
    const details = el('details', { class: 'preview' });
    const previewLen = 400;
    const short = item.text.slice(0, previewLen);
    details.appendChild(el('summary', { text: '预览 / 编辑：' + item.name }));
    const ta = el('textarea', { class: 'textedit', rows: '10', spellcheck: 'false' });
    ta.value = item.text;
    ta.addEventListener('input', () => { item.text = ta.value; });
    details.appendChild(ta);
    details.appendChild(el('div', { class: 'hint', text: '识别或解析有误时可以直接在这里修改，改完再点「开始分析」。' }));
    if (item.text.length > previewLen) details.setAttribute('open', '');
    wrap.appendChild(details);
  });
}

/* ---------------- 进度 ---------------- */
function resetProgress(steps) {
  const box = $('#progress');
  box.innerHTML = '';
  box.style.display = 'block';
  steps.forEach((k) => {
    const line = el('div', { class: 'step', id: 'step-' + k });
    line.appendChild(el('span', { class: 'dot' }));
    line.appendChild(el('span', { class: 'stext', text: STEPS[k] }));
    line.appendChild(el('span', { class: 'sdetail' }));
    box.appendChild(line);
  });
}

function setStep(k, status, detail) {
  const node = document.getElementById('step-' + k);
  if (!node) return;
  node.className = 'step ' + status;
  const d = node.querySelector('.sdetail');
  if (d && detail != null) d.textContent = detail;
  if (status === 'run') {
    const box = $('#progress');
    if (box) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

/* ---------------- 主流程 ---------------- */
async function startAnalysis() {
  if (State.running) return;
  const s = Settings.load();
  if (!s.apiKey) {
    toast('请先在「设置」里填写 DeepSeek API Key', 'err');
    go('settings');
    return;
  }
  if (!State.inputs.length) { toast('请先选择试卷文件，或拍照/选图', 'err'); return; }
  const texts = State.inputs.filter((x) => (x.kind === 'text' || x.kind === 'pdf') && x.text && x.text.trim());
  const images = State.inputs.filter((x) => x.kind === 'image');
  const pdfs = State.inputs.filter((x) => x.kind === 'pdf');
  const pdfImages = pdfs.reduce((n, p) => n + (p.scanned ? 1 : 0), 0);
  if (!texts.length && !images.length && !pdfImages) { toast('没有可分析的内容', 'err'); return; }

  const stepKeys = ['read'];
  if (images.length || pdfImages) stepKeys.push('ocr');
  stepKeys.push('split', 'words', 'phrases');
  if (s.sectionDigest) stepKeys.push('digest');
  stepKeys.push('build');

  State.running = true;
  $('#btnStart').disabled = true;
  $('#btnStart').textContent = '分析中…';
  resetProgress(stepKeys);

  try {
    /* 1. 读取 */
    setStep('read', 'run');
    const docs = texts.map((t) => ({ name: t.name, text: t.text }));
    const scanQueue = images.slice();
    if (pdfImages) {
      setStep('read', 'run', '渲染扫描版 PDF…');
      for (const p of pdfs) {
        if (!p.scanned) continue;
        try {
          const r = await renderPdfPages(p.file, s.pdfMaxPages, (i, total) => {
            setStep('read', 'run', '渲染第 ' + i + ' / ' + total + ' 页');
          });
          r.images.forEach((img, idx) => {
            scanQueue.push(Object.assign({}, img, { kind: 'image', name: p.name + ' 第' + img.page + '页' }));
          });
          if (r.truncated) toast('PDF 共 ' + r.total + ' 页，只识别前 ' + r.images.length + ' 页（可在设置里调整）');
        } catch (e) {
          setStep('read', 'fail', 'PDF 渲染失败：' + (e.message || e));
        }
      }
    }
    setStep('read', 'done', docs.length + ' 个文本' + (pdfImages ? ' / ' + scanQueue.length + ' 页图片' : ''));

    /* 2. 图片转写（含扫描版 PDF 的页面） */
    if (scanQueue.length) {
      setStep('ocr', 'run', '0 / ' + scanQueue.length);
      const parts = [];
      for (let i = 0; i < scanQueue.length; i++) {
        const txt = await ocrImage(scanQueue[i].dataUrl, i + 1, scanQueue.length, (n, total) => {
          setStep('ocr', 'run', n + ' / ' + total);
        });
        parts.push(txt);
      }
      const joined = parts.join('\n\n');
      docs.push({ name: '图片转写（' + scanQueue.length + ' 张）', text: joined });
      State.inputs.push({ kind: 'text', name: '图片转写结果（可编辑）', text: joined });
      renderInputs();
      renderPreview();
      setStep('ocr', 'done', scanQueue.length + ' 张，共 ' + joined.length + ' 字符');
    }

    /* 3. 本地分析 */
    setStep('split', 'run');
    await sleep(30);
    const analysis = analyzeDocs(docs, { minFreq: s.minFreq });
    State.analysis = analysis;
    setStep('split', 'done', analysis.sections.length + ' 个板块 / ' + analysis.totalTokens + ' 词次');

    /* 4. 词汇补全 */
    setStep('words', 'run', '0 / ' + analysis.core.length);
    await enrichWords(analysis.core, (n, total) => setStep('words', 'run', n + ' / ' + total));
    setStep('words', 'done', analysis.core.length + ' 个词');

    /* 5. 短语补全 */
    setStep('phrases', 'run', '0 / ' + analysis.phrases.length);
    if (analysis.phrases.length) {
      await enrichPhrases(analysis.phrases, (n, total) => setStep('phrases', 'run', n + ' / ' + total));
    }
    setStep('phrases', 'done', analysis.phrases.length + ' 条短语');

    /* 6. 板块导读 */
    if (s.sectionDigest) {
      setStep('digest', 'run');
      try {
        await digestSections(analysis.sections);
        setStep('digest', 'done');
      } catch (e) {
        setStep('digest', 'fail', friendlyError(e));
      }
    }

    /* 7. 组装 */
    setStep('build', 'run');
    const report = buildReport({
      files: State.inputs.map((x) => x.name),
      core: analysis.core,
      phrases: analysis.phrases,
      sections: analysis.sections,
      allWords: analysis.words,
      totalTokens: analysis.totalTokens,
      minFreq: analysis.minFreq,
      includeFullVocab: s.includeFullVocab,
    });
    State.report = report;
    renderReport(report);
    setStep('build', 'done');
    go('result');
    toast('分析完成：' + report.counts.words + ' 个核心词，' + report.counts.phrases + ' 条短语');
  } catch (e) {
    console.error(e);
    const running = $$('.step.run');
    running.forEach((n) => { n.className = 'step fail'; n.querySelector('.sdetail').textContent = friendlyError(e); });
    toast(friendlyError(e), 'err');
  } finally {
    State.running = false;
    $('#btnStart').disabled = false;
    $('#btnStart').textContent = '开始分析';
  }
}

/* ---------------- 结果渲染 ---------------- */
function tagHtml(tags) {
  if (!tags || !tags.length) return '';
  return '<span class="tag">' + tags.map((t) => TAG_LABEL[t] || t).join('+') + '</span>';
}

/* 板块名太长：表格里只显示关键层级（Part A · Text 1(2)） */
function shortLabel(text) {
  return String(text)
    .replace(/Section\s+[IVX]+\s*/gi, '')
    .replace(/Reading Comprehension\s*[·・]\s*/gi, '')
    .replace(/^\s*[·・]\s*/, '')
    .trim();
}

/* 板块分布太长会把整行撑高：只显示前两处 + 总数。
   板块名按 " · " 分层，取最具体的一层：
   "Part III Reading Comprehension · Section B" → "Section B"
   "Part A · Text 2(4)" → "Text 2(4)"（保留后面的次数括号）
   单层时去掉 Part 罗马数字前缀 */
function sectionCompact(text) {
  const segs = String(text || '').split(/\s*[·・]\s*/).filter(Boolean);
  let s = segs.length ? String(segs[segs.length - 1]) : '';
  s = s.replace(/^Part\s+(?:[IVXLC]+|\d+)\s+(?=\S)/i, '').trim();
  s = s.replace(/^(?:Listening|Reading)\s+Comprehension\s*/i, '').trim();
  return s || (segs.length ? String(segs[0]) : '');
}

function sectionBrief(detail) {
  const list = (detail || []).map(sectionCompact).filter(Boolean);
  if (!list.length) return '—';
  return list.slice(0, 2).join('；') + (list.length > 2 ? ' 等 ' + list.length + ' 处' : '');
}

function renderReport(report) {
  $('#resultEmpty').style.display = 'none';
  $('#resultBody').style.display = 'block';

  $('#resultMeta').innerHTML =
    '<strong>' + escapeHtml(report.files.join('、')) + '</strong>' +
    '<span class="dim">阈值 ≥ ' + report.minFreq + ' 次 · 出现次数为本次试卷统计 · ' + escapeHtml(report.generatedText) + ' · v' + report.version + '</span>';

  $('#statCards').innerHTML = [
    ['核心词', report.counts.words],
    ['四/六级核心', report.counts.corelist],
    ['基础词', report.counts.basic],
    ['固定短语', report.counts.phrases],
    ['总词次', report.counts.tokens],
    ['板块', report.counts.sections],
  ].map(([k, v]) => '<div class="stat"><b>' + v + '</b><span>' + k + '</span></div>').join('');

  // 板块
  const secRows = report.sections.map((s) => '<tr>' +
    '<td class="lbl">' + escapeHtml(s.label) + '</td>' +
    '<td class="n">' + s.chars + '</td><td class="n">' + s.words + '</td><td class="n">' + s.uniq + '</td>' +
    '<td>' + escapeHtml(s.topic || '') + '</td>' +
    '<td class="dim">' + escapeHtml((s.points || []).join('；')) + '</td></tr>').join('');
  $('#sectionTable tbody').innerHTML = secRows;

  renderTypeTabs(report);
  renderWords();
  renderPhrases();
  renderAllWords();
}

/** 题型切换按钮：固定八项（全部/听力/十五选十/段落匹配/经典阅读/完形填空/翻译/写作），无词的置灰不可点 */
const USER_TABS = [
  { key: 'all', label: '全部' },
  { key: 'listening', label: '听力' },
  { key: 'cloze15', label: '十五选十' },
  { key: 'matching', label: '段落匹配' },
  { key: 'reading', label: '经典阅读' },
  { key: 'cloze', label: '完形填空' },
  { key: 'translation', label: '翻译' },
  { key: 'writing', label: '写作' },
];

function renderTypeTabs(report) {
  const box = $('#typeTabs');
  if (!box) return;
  const present = new Map();
  (report.words || []).forEach((w) => {
    (w.types || []).forEach((t) => present.set(t, (present.get(t) || 0) + 1));
  });
  const total = (report.words || []).length;
  const items = USER_TABS.map((it) => ({
    key: it.key,
    label: it.label,
    n: it.key === 'all' ? total : (present.get(it.key) || 0),
  }));
  if (!items.some((it) => it.key === State.tab && (it.n > 0 || it.key === 'all'))) State.tab = 'all';
  box.innerHTML = items.map((it) => {
    const off = it.n === 0 ? ' off' : '';
    return '<button class="typebtn' + (it.key === State.tab ? ' active' : '') + off +
      '" data-type="' + it.key + '" type="button"' + (it.n === 0 ? ' disabled' : '') + '>' +
      escapeHtml(it.label) + '<span class="n">' + it.n + '</span></button>';
  }).join('');
  box.querySelectorAll('.typebtn').forEach((btn) => btn.addEventListener('click', () => {
    if (btn.disabled) return;
    State.tab = btn.dataset.type;
    box.querySelectorAll('.typebtn').forEach((b) => b.classList.toggle('active', b === btn));
    renderWords();
  }));
}

const QUESTION_TYPES_ORDER = ['listening', 'cloze15', 'matching', 'reading', 'cloze', 'writing', 'translation', 'other'];

/** typeLabel() 定义在 40-export.js，这里直接用（函数声明会提升，浏览器里同作用域共享） */

/** 题型的小徽标（表格里每词标注属于哪个题型） */
function typeChips(types) {
  const list = (types || []).slice().sort((a, b) => QUESTION_TYPES_ORDER.indexOf(a) - QUESTION_TYPES_ORDER.indexOf(b));
  if (!list.length) return '<span class="chip dim">未分类</span>';
  return list.map((t) => '<span class="chip t-' + t + '">' + escapeHtml(typeLabel(t)) + '</span>').join('');
}

/** 真题频度徽标（定性分级，非真题逐篇统计） */
function freqBadge(freq) {
  const f = freq || { grade: 'low', label: '低频' };
  return '<span class="freq f-' + f.grade + '">' + escapeHtml(f.label) + '</span>';
}

function renderWords() {
  const r = State.report;
  if (!r) return;
  const q = State.query.trim().toLowerCase();
  let list = r.words.slice();
  if (State.tab && State.tab !== 'all') {
    list = list.filter((w) => (w.types || []).indexOf(State.tab) >= 0);
  }
  if (q) {
    list = list.filter((w) => w.lemma.toLowerCase().indexOf(q) >= 0 || String(w.zh || '').toLowerCase().indexOf(q) >= 0);
  }
  const k = State.sort.key;
  const dir = State.sort.dir;
  if (k !== 'index') {
    list.sort((a, b) => {
      let va = a[k];
      let vb = b[k];
      if (k === 'lemma') { va = String(va); vb = String(vb); }
      if (k === 'count' || k === 'sectionCount') { va = Number(va); vb = Number(vb); }
      if (va === vb) return a.lemma.localeCompare(b.lemma);
      return (va > vb ? 1 : -1) * dir;
    });
  }

  const rows = list.map((w, i) => '<tr>' +
    '<td class="n">' + (i + 1) + '</td>' +
    '<td class="w">' + escapeHtml(w.lemma) + tagHtml(w.tags) + '</td>' +
    '<td class="pos">' + escapeHtml(w.pos || '—') + '</td>' +
    '<td class="n strong">' + w.count + '</td>' +
    '<td class="fc">' + freqBadge(w.freq) + '</td>' +
    '<td>' + escapeHtml(w.zh || '—') + '</td>' +
    '<td class="forms">' + escapeHtml(formsOf(w) || '—') + '</td>' +
    '<td class="types">' + typeChips(w.types) + '</td>' +
    '<td class="dim">' + escapeHtml(sectionBrief(w.sectionDetail)) + '</td></tr>').join('');
  $('#wordTable tbody').innerHTML = rows || '<tr><td colspan="9" class="empty">没有匹配的词</td></tr>';
  $('#wordCount').textContent = list.length + ' 个';
}

function renderPhrases() {
  const r = State.report;
  if (!r) return;
  const q = State.query.trim().toLowerCase();
  let list = r.phrases.slice();
  if (q) list = list.filter((p) => p.phrase.indexOf(q) >= 0 || String(p.zh || '').indexOf(q) >= 0);
  const rows = list.map((p, i) => '<tr>' +
    '<td class="n">' + (i + 1) + '</td>' +
    '<td class="w">' + escapeHtml(p.phrase) + '</td>' +
    '<td>' + escapeHtml(p.zh || '—') + '</td>' +
    '<td class="n strong">' + p.count + '</td>' +
    '<td class="types">' + typeChips(p.types) + '</td>' +
    '<td class="dim">' + escapeHtml(sectionBrief(p.sectionDetail)) + '</td></tr>').join('');
  $('#phraseTable tbody').innerHTML = rows || '<tr><td colspan="6" class="empty">这份试卷没有提取到固定短语</td></tr>';
  $('#phraseCount').textContent = list.length + ' 条';
}

function renderAllWords() {
  const r = State.report;
  if (!r || !r.allWords.length) { $('#allWrap').style.display = 'none'; return; }
  $('#allWrap').style.display = 'block';
  const q = State.query.trim().toLowerCase();
  let list = r.allWords;
  if (q) list = list.filter((w) => w.lemma.indexOf(q) >= 0);
  const rows = list.slice(0, 2000).map((w, i) => '<tr><td class="n">' + (i + 1) + '</td><td class="w">' +
    escapeHtml(w.lemma) + '</td><td>' + escapeHtml(w.pos || '') + '</td><td>' + escapeHtml(w.zh || '') + '</td>' +
    '<td class="n">' + w.count + '</td></tr>').join('');
  $('#allTable tbody').innerHTML = rows;
  $('#allCount').textContent = list.length + ' 个';
}

/* ---------------- 导出 ---------------- */
async function doExport(kind) {
  const r = State.report;
  if (!r) { toast('还没有分析结果', 'err'); return; }
  const base = '英语试卷分析_' + stamp();
  try {
    if (kind === 'html') {
      const css = document.getElementById('appStyle').textContent;
      download(new Blob([reportHtml(r, css)], { type: 'text/html;charset=utf-8' }), base + '.html');
    } else if (kind === 'md') {
      download(new Blob([reportMarkdown(r)], { type: 'text/markdown;charset=utf-8' }), base + '.md');
    } else if (kind === 'json') {
      download(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json;charset=utf-8' }), base + '.json');
    } else if (kind === 'csv') {
      download(new Blob([reportCsv(r, 'words')], { type: 'text/csv;charset=utf-8' }), base + '_核心词.csv');
      await sleep(600);
      download(new Blob([reportCsv(r, 'phrases')], { type: 'text/csv;charset=utf-8' }), base + '_核心短语.csv');
    } else if (kind === 'docx') {
      const blob = await reportDocx(r);
      download(blob, base + '.docx');
    } else if (kind === 'text') {
      const texts = State.inputs.filter((x) => x.kind === 'text').map((x) => x.text).join('\n\n');
      download(new Blob([texts], { type: 'text/plain;charset=utf-8' }), base + '_原文.txt');
    }
    toast('已生成文件，iPad 上会提示「存储到文件」');
  } catch (e) {
    console.error(e);
    toast('导出失败：' + (e.message || e), 'err');
  }
}

/* ---------------- 设置页 ---------------- */
function renderSettings() {
  const s = Settings.load();
  const p = providerOf(s);
  const sel = $('#provider');
  if (sel) {
    sel.innerHTML = '';
    Object.keys(PROVIDERS).forEach((k) => {
      sel.appendChild(el('option', { value: k, text: PROVIDERS[k].name + (PROVIDERS[k].free === true && !/免费/.test(PROVIDERS[k].name) ? '（免费）' : '') }));
    });
    sel.value = s.provider;
  }
  $('#apiKey').value = s.apiKey || '';
  $('#apiKey').placeholder = p.keyUrl ? '把 Key 粘贴到这里' : 'sk-...';
  $('#model').value = s.model;
  $('#baseUrl').value = s.baseUrl;
  $('#imageDetail').value = s.imageDetail;
  const km = $('#keyHint');
  if (km) {
    km.innerHTML = '';
    km.appendChild(document.createTextNode(p.hint || ''));
    if (p.keyUrl) {
      const a = el('a', { href: p.keyUrl, target: '_blank', rel: 'noopener', text: ' 去令牌页面 →' });
      a.style.color = 'var(--accent)';
      km.appendChild(a);
    }
  }
  const pl = $('#providerTip');
  if (pl) {
    const f = p.free;
    pl.textContent = f === true ? '当前服务商免费' : (f === '部分模型免费' ? '当前服务商有免费模型，注意选带“免费”标注的模型' : (f === false ? '当前服务商按量付费' : ''));
    pl.className = 'hint ' + (f === true ? 'ok' : '');
  }
  // 需要代理的服务商：给出醒目提示 + 一键换回免代理方案
  const pw = $('#proxyWarn');
  if (pw) {
    const direct = /open\.bigmodel\.cn|api\.z\.ai/.test(String(s.baseUrl || ''));
    pw.style.display = (p.needsProxy && direct) ? '' : 'none';
    if (p.needsProxy && direct) {
      pw.innerHTML = '';
      pw.appendChild(el('div', { text: '⚠ 智谱官方接口不允许网页直连（浏览器跨域预检被拒），必须先中转：' }));
      pw.appendChild(el('div', { text: '① 把「接口地址」换成你的 Worker 代理地址；或 ② 用免代理的免费方案。' }));
      const b = el('button', { class: 'btn small', type: 'button', text: '改用魔搭免费版（免代理）' });
      b.addEventListener('click', () => {
        $('#provider').value = 'modelscope';
        $('#model').value = PROVIDERS.modelscope.model;
        $('#baseUrl').value = PROVIDERS.modelscope.base;
        persist();
        renderSettings();
        toast('已切换到魔搭，粘贴魔搭令牌即可用');
      });
      pw.appendChild(b);
    }
  }
  const dl = $('#modelList');
  if (dl) {
    dl.innerHTML = '';
    (p.models || []).forEach((m) => dl.appendChild(el('option', { value: m })));
  }
  if ($('#minFreqTop')) $('#minFreqTop').value = s.minFreq;
  if ($('#minFreqSet')) $('#minFreqSet').value = s.minFreq;
  $('#chkFullVocab').checked = !!s.includeFullVocab;
  $('#chkSectionDigest').checked = !!s.sectionDigest;
  $('#pdfMaxPages').value = s.pdfMaxPages;
  $('#cacheInfo').textContent = '已缓存 ' + Store.caches() + ' 条数据（设置 + 词条记忆）';
  $('#versionInfo').textContent = 'v' + APP_VERSION + ' · 构建 ' + APP_BUILD;
}

function bindSettings() {
  const persist = () => {
    Settings.save({
      provider: $('#provider').value,
      apiKey: $('#apiKey').value.trim(),
      model: $('#model').value.trim(),
      baseUrl: $('#baseUrl').value.trim(),
      imageDetail: $('#imageDetail').value,
      minFreq: Math.max(2, Math.min(20, Number($('#minFreqTop').value) || 3)),
      includeFullVocab: $('#chkFullVocab').checked,
      sectionDigest: $('#chkSectionDigest').checked,
      pdfMaxPages: Math.max(1, Math.min(40, Number($('#pdfMaxPages').value) || 16)),
    });
  };
  ['apiKey', 'model', 'baseUrl', 'imageDetail', 'minFreqSet', 'chkFullVocab', 'chkSectionDigest', 'pdfMaxPages'].forEach((id) => {
    const node = document.getElementById(id);
    if (node) node.addEventListener('change', () => { persist(); renderSettings(); });
  });

  // 切换服务商：自动带出默认模型与接口地址
  $('#provider').addEventListener('change', () => {
    const p = PROVIDERS[$('#provider').value] || PROVIDERS.modelscope;
    $('#model').value = p.model || '';
    $('#baseUrl').value = p.base;
    persist();
    renderSettings();
    toast('已切换到 ' + p.name + '，记得填这个服务商的 Key');
  });

  $('#btnShowKey').addEventListener('click', () => {
    const inp = $('#apiKey');
    inp.type = inp.type === 'password' ? 'text' : 'password';
    $('#btnShowKey').textContent = inp.type === 'password' ? '显示' : '隐藏';
  });

  $('#btnTest').addEventListener('click', async () => {
    const btn = $('#btnTest');
    const out = $('#testOut');
    persist();
    btn.disabled = true;
    out.textContent = '正在测试…';
    out.className = 'hint';
    try {
      const r = await testConnection();
      out.textContent = '连接正常：' + r.model + ' · ' + r.ms + 'ms · 返回「' + r.text + '」';
      out.className = 'hint ok';
    } catch (e) {
      out.textContent = '连接失败：' + friendlyError(e);
      out.className = 'hint err';
    } finally {
      btn.disabled = false;
    }
  });

  $('#btnClearCache').addEventListener('click', () => {
    const n = Store.clearEnrichCache();
    renderSettings();
    toast('已清除 ' + n + ' 条词条缓存');
  });

  $('#btnResetAll').addEventListener('click', () => {
    if (!confirm('确定清空全部本地数据（API Key、设置、缓存）？')) return;
    localStorage.removeItem('exampwa:settings');
    Store.clearEnrichCache();
    renderSettings();
    toast('已清空');
  });
}

/* ---------------- 文件选择 ---------------- */
async function addFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  for (const f of files) {
    try {
      const item = await readInput(f);
      if (item.kind === 'image') item.preview = item.dataUrl;
      State.inputs.push(item);
    } catch (e) {
      toast(e.message || ('读取失败：' + f.name), 'err');
    }
  }
  renderInputs();
  renderPreview();
}

function bindInputs() {
  $('#fileDocx').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
  $('#fileCamera').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
  $('#fileAlbum').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });

  const drop = $('#dropZone');
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.add('over');
  }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => {
    e.preventDefault();
    drop.classList.remove('over');
  }));
  drop.addEventListener('drop', (e) => {
    if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
  });

  $('#btnStart').addEventListener('click', startAnalysis);
  $('#btnClearInputs').addEventListener('click', () => {
    if (!State.inputs.length) return;
    State.inputs = [];
    renderInputs();
    renderPreview();
    $('#progress').style.display = 'none';
  });

  $('#minFreqTop').addEventListener('change', () => {
    const v = Math.max(2, Math.min(20, Number($('#minFreqTop').value) || 3));
    Settings.save({ minFreq: v });
    if ($('#minFreqSet')) $('#minFreqSet').value = v;
  });

  $('#query').addEventListener('input', (e) => {
    State.query = e.target.value;
    renderWords();
    renderPhrases();
    renderAllWords();
  });

  $$('#wordTable th[data-sort]').forEach((th) => th.addEventListener('click', () => {
    const key = th.dataset.sort;
    if (State.sort.key === key) State.sort.dir *= -1;
    else State.sort = { key: key, dir: key === 'lemma' ? 1 : -1 };
    $$('#wordTable th').forEach((x) => x.classList.remove('sorted'));
    th.classList.add('sorted');
    renderWords();
  }));

  $$('.exportbtn').forEach((btn) => btn.addEventListener('click', () => doExport(btn.dataset.kind)));
  $$('.navbtn').forEach((btn) => btn.addEventListener('click', () => go(btn.dataset.go)));
}

/* ---------------- 启动 ---------------- */
function initPWA() {
  if ('serviceWorker' in navigator) {
    // 首次访问时 controller 为空；只有「此前已被旧版本接管」再发生变化，才提示有新版本
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('./sw.js', { scope: './' }).then((reg) => {
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    }).catch((e) => console.warn('SW 注册失败', e));

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return;
      const bar = $('#updateBar');
      if (bar) bar.style.display = 'flex';
    });
  }
  // 版本号
  const v = $('#verBadge');
  if (v) v.textContent = 'v' + APP_VERSION;
}

function boot() {
  bindInputs();
  bindSettings();
  renderInputs();
  renderSettings();
  initPWA();
  $('#reloadBtn').addEventListener('click', () => window.location.reload());
  $('#progress').style.display = 'none';
  go('analyze');

  // 深链接 #settings
  if (location.hash === '#settings') go('settings');
  if (location.hash === '#result' && State.report) go('result');
  if (new URLSearchParams(location.search).get('demo') === '1') startDemo();
}

/* ---------------- 离线演示（?demo=1）：不调用任何 API，用内置试卷跑一遍本地分析 ---------------- */
const DEMO_TEXT = `2026 年全国硕士研究生招生考试英语（一）模拟卷
Section I Use of English
Directions: Read the following text. Choose the best word(s) for each numbered blank.
The relationship between technology and learning has changed dramatically over the past two decades. When online platforms first appeared, many educators worried that students would lose the discipline that traditional classrooms provided. Today those fears look exaggerated. Research on blended instruction suggests that carefully designed digital courses can improve engagement, especially for learners who work full time and study in the evening. What matters is not the medium itself but the quality of the interaction it supports.
Section II Reading Comprehension
Part A
Directions: Read the following four texts. Answer the questions below each text by choosing A, B, C or D.
Text 1
Remote work was once considered a temporary arrangement, a compromise accepted only when an office was unavailable. Five years of experience have changed that assumption. Surveys of knowledge workers consistently report that a flexible schedule matters more than a higher salary, and companies that insist on full attendance now struggle to attract experienced engineers. Yet the shift is not without cost. Junior employees who never share a room with senior colleagues report difficulty in learning the unwritten rules of their profession, and managers admit that informal collaboration has become harder to sustain.
The most successful organizations have responded by treating presence as a tool rather than a rule. Teams gather for a few days each month to plan, review and teach, and they spend the remaining weeks working wherever they concentrate best. This arrangement requires a degree of trust that many firms still lack, but where it has been adopted, both retention and output have improved. The lesson is simple: flexibility works when it is paired with deliberate investment in relationships.
Text 2
The debate over artificial intelligence in education tends to divide into two camps. One camp insists that machines will replace teachers, the other that machines can never understand a student. Neither position is useful. What the evidence actually shows is that intelligent tutoring systems are excellent at drilling vocabulary, checking grammar and providing immediate feedback on routine exercises, while human teachers remain far better at motivating a discouraged learner, judging whether a question is worth pursuing, and noticing that a quiet student has stopped paying attention.
The sensible conclusion is that the two should be combined. A student who practices grammar with software for twenty minutes and then discusses an essay with a teacher receives more value than a student who does either alone. Schools that treat technology as a substitute for teachers waste money; schools that treat it as a supplement to teachers improve results. The distinction sounds obvious, yet it is routinely ignored in policy documents that promise transformation while funding nothing but hardware.
Text 3
Cities have always been engines of opportunity, and they have always been expensive. What is new is the speed at which housing costs now outrun wages in successful regions. When a city becomes attractive, demand for housing rises faster than construction can respond, and the people who provide essential services, nurses, teachers, drivers, are pushed to the outskirts. The result is a city that works during the day and empties at night, sustained by long commutes that consume both time and fuel.
Economists broadly agree on the remedy: build more homes where jobs are located, and stop treating every proposal for denser housing as an attack on neighbourhood character. The politics, however, remain difficult, because the benefits of new housing are diffuse and the inconveniences are concentrated. Local residents who already own their homes have little reason to welcome construction, while the workers who would benefit most often cannot vote in the district where they are employed. Progress therefore depends on institutions willing to accept short term unpopularity for long term gain.
Text 4
Reading for pleasure has declined among adolescents, and the explanations offered for the decline are usually incomplete. Screens are blamed, and screens certainly compete for attention, but young people in previous generations also had distractions. A more persuasive account points to the disappearance of unstructured time. A child whose afternoon is divided into scheduled activities rarely stumbles upon a book out of boredom, and boredom, it turns out, is one of the most reliable paths into reading.
Teachers can help by protecting quiet periods in the school day and by allowing students to choose what they read, even when the choice seems trivial. A student who finishes a graphic novel has learned something that a student who abandons a classic has not: that reading is a source of pleasure rather than a duty. Once that lesson is learned, difficult books become possible; before it is learned, they remain obstacles.
Part B
Directions: In the following text, some sentences have been removed. Choose the most suitable sentence for each numbered gap.
The idea of lifelong learning has moved from the margins of education policy to its centre. Employers now expect workers to update their skills repeatedly, and governments describe adult education as an investment in national competitiveness. (41) ______. The assumption is that anyone can learn anything at any age, provided the material is well designed and the learner is motivated.
Part C
Directions: Read the following text carefully and then translate the underlined segments into Chinese.
The value of a university education cannot be measured by the salary of its graduates alone. A university teaches students how to ask questions that have no immediate answer, how to read a difficult argument sympathetically before rejecting it, and how to work with people whose assumptions differ from their own. These abilities are difficult to test, which is precisely why they are valuable.
Section III Writing
Part A
Directions: Write a letter of about 100 words to a friend who is considering studying abroad.
Part B
Directions: Write an essay of 160-200 words based on the following topic: the importance of lifelong learning.`;

const DEMO_META = {
  "student": { pos: 'n.', zh: '学生；学者', uk: '/ˈstjuːdnt/', us: '/ˈstuːdnt/', syll: 2, stress: 1, tags: ["ky"] },
  "learn": { pos: 'v.', zh: '学，学习', uk: '/lɜːn/', us: '/lɜrn/', syll: 1, stress: 1, tags: ["cet4"] },
  "teacher": { pos: 'n.', zh: '教师；导师', uk: '/ˈtiːtʃə/', us: '/ˈtiːtʃər/', syll: 2, stress: 1, tags: ["ky"] },
  "work": { pos: 'n./v.', zh: '工作，劳动；起作用', uk: '/wɜːk/', us: '/wɜrk/', syll: 1, stress: 1, tags: [] },
  "read": { pos: 'v.', zh: '读，看懂', uk: '/riːd/', us: '/riːd/', syll: 1, stress: 1, tags: ["cet4"] },
  "difficult": { pos: 'adj.', zh: '困难的；不随和的', uk: '/ˈdɪfɪkəlt/', us: '/ˈdɪfɪkəlt/', syll: 3, stress: 1, tags: ["cet6", "ky"] },
  "education": { pos: 'n.', zh: '教育；训导', uk: '/ˌedʒuˈkeɪʃn/', us: '/ˌedʒəˈkeɪʃn/', syll: 4, stress: 3, tags: ["ky", "cet4"] },
  "house": { pos: 'n./v.', zh: '房屋，住宅；商号', uk: '/haʊs/', us: '/haʊs/', syll: 1, stress: 1, tags: ["cet6", "cet4"] },
  "provide": { pos: 'v.', zh: '提供；供应；规定', uk: '/prəˈvaɪd/', us: '/prəˈvaɪd/', syll: 2, stress: 2, tags: ["cet6", "ky"] },
  "remain": { pos: 'v.', zh: '保持；剩余；留下', uk: '/rɪˈmeɪn/', us: '/rɪˈmeɪn/', syll: 2, stress: 2, tags: ["cet6", "ky"] },
  "treat": { pos: 'v./n.', zh: '治疗；对待；探讨', uk: '/triːt/', us: '/triːt/', syll: 1, stress: 1, tags: ["cet6", "ky"] },
  "assumption": { pos: 'n.', zh: '假定，设想；承担', uk: '/əˈsʌmpʃn/', us: '/əˈsʌmpʃn/', syll: 3, stress: 2, tags: ["cet6", "ky"] },
  "become": { pos: 'v.', zh: '变得；变成；成为', uk: '/bɪˈkʌm/', us: '/bɪˈkʌm/', syll: 2, stress: 2, tags: ["cet4"] },
  "city": { pos: 'n.', zh: '城市，都市', uk: '/ˈsɪti/', us: '/ˈsɪti/', syll: 2, stress: 1, tags: ["cet4"] },
  "day": { pos: 'n.', zh: '(一)天；白昼', uk: '/deɪ/', us: '/deɪ/', syll: 1, stress: 1, tags: ["cet4"] },
  "improve": { pos: 'v.', zh: '变得更好；改善', uk: '/ɪmˈpruːv/', us: '/ɪmˈpruːv/', syll: 2, stress: 2, tags: ["cet6", "ky"] },
  "learner": { pos: 'n.', zh: '学习者', uk: '/ˈlɜːnə/', us: '/ˈlɜrnər/', syll: 2, stress: 1, tags: ["ky"] },
  "person": { pos: 'n.', zh: '人；身体', uk: '/ˈpɜːsn/', us: '/ˈpɜrsn/', syll: 2, stress: 1, tags: ["cet4"] },
  "school": { pos: 'n.', zh: '学校；学院', uk: '/skuːl/', us: '/skuːl/', syll: 1, stress: 1, tags: ["cet4"] },
  "time": { pos: 'n.', zh: '时间；次数；时代', uk: '/taɪm/', us: '/taɪm/', syll: 1, stress: 1, tags: ["cet4"] },
  "worker": { pos: 'n.', zh: '工人；工作者', uk: '/ˈwɜːkə/', us: '/ˈwɜrkər/', syll: 2, stress: 1, tags: [] },
  "online": { pos: 'adj./adv.', zh: '在线的；联机地', uk: '/ˌɒnˈlaɪn/', us: '/ˌɑːnˈlaɪn/', syll: 2, stress: 2, tags: [] }
};

const DEMO_PHRASES = {
  'rather than': '而不是；与其说',
  'insist on': '坚持（做）某事',
  'out of': '出于；从…中',
  'respond to': '对…作出反应',
};

function startDemo() {
  const s = Settings.load();
  const analysis = analyzeDocs([{ name: '演示：考研英语模拟卷', text: DEMO_TEXT }], { minFreq: s.minFreq });
  analysis.core.forEach((w) => {
    const m = DEMO_META[w.lemma] || { pos: w.pos || '—', zh: '', tags: [] };
    /* 核心词表已经给出词性 / 释义 / 大纲标记时以词表为准，演示数据只补空缺，
       这样「大纲标记」与「核心词频度」两列不会互相打架 */
    Object.assign(w, {
      pos: w.pos || m.pos,
      zh: w.zh || m.zh,
      formsText: '', lemmaModel: w.lemma,
    });
  });
  // 演示里只补充词典没有的释义，不要覆盖分析阶段词典已给出的中文
  analysis.phrases.forEach((p) => {
    const extra = DEMO_PHRASES[p.phrase] || DEMO_PHRASES[String(p.phrase).replace(/s\b/, '')] || '';
    if (extra && !p.zh) p.zh = extra;
  });
  analysis.sections.forEach((x) => { x.topic = '演示板块（未调用 API）'; });
  const report = buildReport({
    files: ['演示数据（离线，不发请求）'],
    core: analysis.core,
    phrases: analysis.phrases,
    sections: analysis.sections,
    allWords: analysis.words,
    totalTokens: analysis.totalTokens,
    minFreq: analysis.minFreq,
    includeFullVocab: s.includeFullVocab,
  });
  State.report = report;
  State.analysis = analysis;
  renderReport(report);
  go('result');
  toast('演示模式：数据来自内置试卷，未调用 API');
}

document.addEventListener('DOMContentLoaded', boot);
