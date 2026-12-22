/* ============================================================
 * 40-export.js —— 报告组装与导出（HTML / Markdown / CSV / JSON / Word）
 * ============================================================ */
'use strict';

const TAG_LABEL = { cet4: '四级', cet6: '六级', ky: '考研' };

function tagText(tags) {
  if (!tags || !tags.length) return '';
  return '【' + tags.map((t) => TAG_LABEL[t] || t).join('+') + '】';
}

function tagPlain(tags) {
  if (!tags || !tags.length) return '—';
  return tags.map((t) => TAG_LABEL[t] || t).join('+');
}

function formsOf(w) {
  if (w.formsText) return w.formsText;
  if (w.forms && w.forms.length) return w.forms.map((f) => f.surface + '×' + f.count).join('，');
  return '';
}

/** 题型文字（导出用） */
function typeLabel(key) {
  const t = (typeof QUESTION_TYPES !== 'undefined' && QUESTION_TYPES[key]) || null;
  return t ? t.label : key;
}

function typeText(types) {
  const list = (types || []).slice();
  if (!list.length) return '未分类';
  return list.map((t) => typeLabel(t)).join('、');
}

/** 频度文字（依据四级/六级核心词表分级） */
function freqText(w) {
  const f = w && w.freq;
  return f && f.label ? f.label : '超纲';
}

const FREQ_SCOPE_NOTE = '频度依据《英语四级核心词》《英语六级核心词》词表分级（考纲核心词表，非真题逐篇统计）';

function buildReport(ctx) {
  const { files, core, phrases, sections, allWords, totalTokens, minFreq, includeFullVocab } = ctx;
  const syllabus = core.filter((w) => w.tags && w.tags.length);
  const general = core.filter((w) => !(w.tags && w.tags.length));
  const corelist = core.filter((w) => w.freq && (w.freq.grade === 'cet4' || w.freq.grade === 'cet6'));
  const basic = core.filter((w) => w.freq && w.freq.grade === 'basic');
  const now = new Date();

  return {
    version: APP_VERSION,
    build: APP_BUILD,
    generatedAt: now.toISOString(),
    generatedText: now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()) + ' ' +
      pad2(now.getHours()) + ':' + pad2(now.getMinutes()),
    files: files,
    minFreq: minFreq,
    phraseRange: '固定搭配（动词短语 / 介词搭配 / 固定表达）',
    counts: {
      words: core.length,
      syllabus: syllabus.length,
      general: general.length,
      corelist: corelist.length,
      basic: basic.length,
      phrases: phrases.length,
      tokens: totalTokens,
      sections: sections.length,
      uniq: allWords.length,
    },
    sections: sections,
    words: core,
    syllabusWords: syllabus,
    generalWords: general,
    corelistWords: corelist,
    basicWords: basic,
    phrases: phrases,
    allWords: includeFullVocab ? allWords : [],
  };
}

/* ---------------- 导出：CSV ---------------- */
function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function reportCsv(report, kind) {
  const head = ['序号', '单词', '大纲', '词性', '本卷次数', '核心词频度', '中文释义', '覆盖板块', '词形变化', '题型', '板块分布'];
  const rows = [head];
  if (kind === 'phrases') {
    rows[0] = ['序号', '短语', '中文释义', '次数', '题型', '板块分布'];
    report.phrases.forEach((p, i) => rows.push([i + 1, p.phrase, p.zh || '', p.count,
      typeText(p.types), p.sectionDetail.join('；')]));
  } else {
    report.words.forEach((w, i) => rows.push([i + 1, w.lemma + tagText(w.tags), tagPlain(w.tags), w.pos,
      w.count, freqText(w), w.zh, w.sectionCount, formsOf(w), typeText(w.types), w.sectionDetail.join('；')]));
  }
  return '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
}

/* ---------------- 导出：Markdown ---------------- */
function reportMarkdown(report) {
  const L = [];
  L.push('# 英语试卷高频核心词 / 短语分析报告');
  L.push('');
  L.push('- 分析文件：' + report.files.join('、'));
  L.push('- 生成时间：' + report.generatedText);
  L.push('- 高频阈值：出现 ≥ ' + report.minFreq + ' 次');
  L.push('- 短语收录：仅固定搭配（动词短语 / 介词搭配 / 固定表达）');
  L.push('- 版本：v' + report.version + '（' + report.build + '）');
  L.push('');
  L.push('## 一、总览');
  L.push('');
  L.push('| 项目 | 内容 |');
  L.push('| --- | --- |');
  L.push('| 核心词数量 | ' + report.counts.words + ' |');
  L.push('| 其中四/六级核心 | ' + (report.counts.corelist || 0) + ' |');
  L.push('| 其中基础词 | ' + (report.counts.basic || 0) + ' |');
  L.push('| 其中超纲词 | ' + Math.max(0, report.counts.words - (report.counts.corelist || 0) - (report.counts.basic || 0)) + ' |');
  L.push('| 核心短语数量 | ' + report.counts.phrases + ' |');
  L.push('| 总词次 | ' + report.counts.tokens + ' |');
  L.push('| 板块数量 | ' + report.counts.sections + ' |');
  L.push('');
  L.push('## 二、板块统计');
  L.push('');
  L.push('| 板块 | 字符数 | 词次 | 不同单词 | 主题 |');
  L.push('| --- | --- | --- | --- | --- |');
  report.sections.forEach((s) => L.push('| ' + s.label + ' | ' + s.chars + ' | ' + s.words + ' | ' + s.uniq + ' | ' + (s.topic || '') + ' |'));
  L.push('');
  const table = (title, words) => {
    if (!words.length) return;
    L.push('## ' + title + '（' + words.length + '）');
    L.push('');
    L.push('| # | 单词 | 大纲 | 词性 | 释义 | 本卷次数 | 核心词频度 | 词形变化 | 题型 |');
    L.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    words.forEach((w, i) => L.push('| ' + (i + 1) + ' | ' + w.lemma + ' | ' + tagPlain(w.tags) + ' | ' + w.pos + ' | ' +
      String(w.zh || '').replace(/\|/g, '/') + ' | ' + w.count + ' | ' + freqText(w) + ' | ' +
      formsOf(w) + ' | ' + typeText(w.types) + ' |'));
    L.push('');
  };
  table('三、核心词汇（全部）', report.words);
  table('四、四/六级核心词', report.corelistWords || []);
  table('五、基础词', report.basicWords || []);
  if (report.phrases.length) {
    L.push('## 六、核心短语（' + report.phrases.length + '）');
    L.push('');
    L.push('| # | 短语 | 释义 | 次数 | 题型 |');
    L.push('| --- | --- | --- | --- | --- |');
    report.phrases.forEach((p, i) => L.push('| ' + (i + 1) + ' | ' + p.phrase + ' | ' + (p.zh || '') + ' | ' +
      p.count + ' | ' + typeText(p.types) + ' |'));
    L.push('');
  }
  return L.join('\n');
}

/* ---------------- 导出：独立 HTML ---------------- */
function reportHtml(report, css) {
  const rows = (words) => words.map((w, i) => '<tr><td class="n">' + (i + 1) + '</td><td class="w">' + escapeHtml(w.lemma) + tagText(w.tags) +
    '</td><td class="pos">' + escapeHtml(w.pos) + '</td><td class="n strong">' + w.count + '</td><td class="fc">' + escapeHtml(freqText(w)) +
    '</td><td>' + escapeHtml(w.zh) + '</td><td class="forms">' + escapeHtml(formsOf(w)) +
    '</td><td class="types">' + escapeHtml(typeText(w.types)) + '</td><td class="dim">' + escapeHtml(w.sectionDetail.join('；')) +
    '</td></tr>').join('');
  const wtable = (words) => '<table class="tbl-words"><colgroup><col style="width:3.5%"><col style="width:12%"><col style="width:6.5%"><col style="width:9.5%"><col style="width:9.5%"><col style="width:18%"><col style="width:14%"><col style="width:13.5%"><col style="width:13.5%"></colgroup><thead><tr><th>#</th><th>单词</th><th>词性</th><th>本卷次数</th><th>核心词频度</th><th>中文释义</th><th>词形变化</th><th>题型</th><th>板块分布</th></tr></thead><tbody>' + rows(words) + '</tbody></table>';

  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>英语试卷高频核心词分析 ' + escapeHtml(report.generatedText) + '</title><style>' + css + '</style></head><body>' +
    '<main class="report-export"><h1>英语试卷高频核心词 / 短语分析报告</h1>' +
    '<p class="meta">文件：' + escapeHtml(report.files.join('、')) + ' ｜ 阈值：≥ ' + report.minFreq + ' 次 ｜ 生成：' +
    escapeHtml(report.generatedText) + ' ｜ v' + report.version + '</p>' +
    '<h2>板块统计</h2><table><thead><tr><th>板块</th><th>字符数</th><th>词次</th><th>不同单词</th><th>主题</th></tr></thead><tbody>' +
    report.sections.map((s) => '<tr><td>' + escapeHtml(s.label) + '</td><td class="n">' + s.chars + '</td><td class="n">' + s.words +
      '</td><td class="n">' + s.uniq + '</td><td>' + escapeHtml(s.topic || '') + '</td></tr>').join('') + '</tbody></table>' +
    '<h2>核心词汇（' + report.words.length + '）</h2>' + wtable(report.words) +
    (report.phrases.length ? '<h2>核心短语（' + report.phrases.length + '）</h2><table class="tbl-phrases"><colgroup><col style="width:4%"><col style="width:26%"><col style="width:34%"><col style="width:8%"><col style="width:14%"><col style="width:14%"></colgroup><thead><tr><th>#</th><th>短语</th><th>释义</th><th>次数</th><th>题型</th><th>板块分布</th></tr></thead><tbody>' +
      report.phrases.map((p, i) => '<tr><td>' + (i + 1) + '</td><td class="w">' + escapeHtml(p.phrase) +
        '</td><td>' + escapeHtml(p.zh || '') + '</td><td class="n">' + p.count + '</td><td class="dim">' + escapeHtml(typeText(p.types)) +
        '</td><td class="dim">' + escapeHtml(p.sectionDetail.join('；')) + '</td></tr>').join('') + '</tbody></table>' : '') +
    '</main></body></html>';
}

/* ---------------- 导出：Word (.docx) ---------------- */
function xmlEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
}

function docxPara(text, opts) {
  const o = opts || {};
  const sz = o.size || 18;
  const bold = o.bold ? '<w:b/>' : '';
  const align = o.align ? '<w:jc w:val="' + o.align + '"/>' : '';
  return '<w:p><w:pPr><w:spacing w:after="60"/><w:rPr><w:sz w:val="' + sz + '"/>' + bold + '</w:rPr>' + align + '</w:pPr>' +
    '<w:r><w:rPr><w:sz w:val="' + sz + '"/>' + bold + '</w:rPr><w:t xml:space="preserve">' + xmlEsc(text) + '</w:t></w:r></w:p>';
}

function docxTable(headers, rows, widths) {
  const cell = (text, w, bold) => '<w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>' +
    '<w:p><w:pPr><w:spacing w:after="0"/><w:rPr><w:sz w:val="14"/>' + (bold ? '<w:b/>' : '') + '</w:rPr></w:pPr>' +
    '<w:r><w:rPr><w:sz w:val="14"/>' + (bold ? '<w:b/>' : '') + '</w:rPr><w:t xml:space="preserve">' + xmlEsc(text) + '</w:t></w:r></w:p></w:tc>';
  const tr = (cells, bold, header) => '<w:tr>' + (header ? '<w:trPr><w:tblHeader/></w:trPr>' : '') +
    cells.map((c, i) => cell(c, widths[i] || 1200, bold)).join('') + '</w:tr>';
  const grid = '<w:tblGrid>' + widths.map((w) => '<w:gridCol w:w="' + w + '"/>').join('') + '</w:tblGrid>';
  return '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/><w:tblLayout w:type="fixed"/>' +
    '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="BFBFBF"/><w:left w:val="single" w:sz="4" w:color="BFBFBF"/>' +
    '<w:bottom w:val="single" w:sz="4" w:color="BFBFBF"/><w:right w:val="single" w:sz="4" w:color="BFBFBF"/>' +
    '<w:insideH w:val="single" w:sz="4" w:color="BFBFBF"/><w:insideV w:val="single" w:sz="4" w:color="BFBFBF"/></w:tblBorders></w:tblPr>' +
    grid + tr(headers, true, true) + rows.map((r) => tr(r, false, false)).join('') + '</w:tbl>';
}

async function reportDocx(report) {
  const body = [];
  body.push(docxPara('英语试卷高频核心词 / 短语分析报告', { size: 32, bold: true, align: 'center' }));
  body.push(docxPara('文件：' + report.files.join('、'), { size: 18 }));
  body.push(docxPara('阈值：出现 ≥ ' + report.minFreq + ' 次 ｜ 短语：仅固定搭配 ｜ 生成：' + report.generatedText + ' ｜ v' + report.version, { size: 18 }));

  body.push(docxPara('一、总览', { size: 24, bold: true }));
  body.push(docxTable(['项目', '内容'], [
    ['核心词数量', report.counts.words], ['其中四/六级核心', report.counts.corelist || 0], ['其中基础词', report.counts.basic || 0],
    ['其中超纲词', Math.max(0, report.counts.words - (report.counts.corelist || 0) - (report.counts.basic || 0))],
    ['核心短语数量', report.counts.phrases], ['总词次', report.counts.tokens], ['板块数量', report.counts.sections],
  ], [2600, 2600]));

  body.push(docxPara('二、板块统计', { size: 24, bold: true }));
  body.push(docxTable(['板块', '字符数', '词次', '不同单词', '主题'], report.sections.map((s) => [s.label, s.chars, s.words, s.uniq, s.topic || '']),
    [4600, 1200, 1200, 1400, 4200]));

  body.push(docxPara('三、核心词汇（' + report.words.length + '）', { size: 24, bold: true }));
  body.push(docxTable(['#', '单词', '大纲', '词性', '释义', '本卷次数', '核心词频度', '词形变化', '题型'],
    report.words.map((w, i) => [i + 1, w.lemma, tagPlain(w.tags), w.pos, w.zh, w.count, freqText(w), formsOf(w), typeText(w.types)]),
    [500, 1700, 900, 800, 3400, 800, 1400, 3000, 1400]));

  if (report.phrases.length) {
    body.push(docxPara('四、核心短语（' + report.phrases.length + '）', { size: 24, bold: true }));
    body.push(docxTable(['#', '短语', '释义', '次数', '题型'],
      report.phrases.map((p, i) => [i + 1, p.phrase, p.zh, p.count, typeText(p.types)]),
      [500, 3200, 5200, 700, 1600]));
  }

  const documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    body.join('') +
    '<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>' +
    '<w:pgMar w:top="900" w:right="900" w:bottom="900" w:left="900" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>' +
    '</w:body></w:document>';

  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '</Types>';

  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  const docRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';

  const styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/></w:style>' +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="宋体"/>' +
    '<w:sz w:val="18"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>';

  return makeZip([
    { name: '[Content_Types].xml', data: enc.encode(contentTypes) },
    { name: '_rels/.rels', data: enc.encode(rels) },
    { name: 'word/document.xml', data: enc.encode(documentXml) },
    { name: 'word/_rels/document.xml.rels', data: enc.encode(docRels) },
    { name: 'word/styles.xml', data: enc.encode(styles) },
  ]);
}
