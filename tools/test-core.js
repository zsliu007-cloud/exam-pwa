/* 离线自测：在 Node(Electron) 里跑本地分析引擎与导出器 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.dirname(path.dirname(__filename));
const SRC = path.join(ROOT, 'src');

const files = ['00-core.js', '16-corewords.js', '20-text.js', '40-export.js'];
const code = files.map((f) => fs.readFileSync(path.join(SRC, f), 'utf8')).join('\n')
  .replace("'use strict';", '');

const sandbox = new Function(
  'exports',
  'TextEncoder',
  'CompressionStream',
  'DecompressionStream',
  code + '\n;return {analyzeDocs, reportMarkdown, reportHtml, reportCsv, reportDocx, lemmatize, ' +
    'STOPWORDS, STUDY_STOPWORDS, collocIndex, findCollocations, questionTypeOf, frequencyOf, ' +
    'QUESTION_TYPES, escapeHtml, coreOf, coreIndex, CORE_ROWS};'
);
const api = sandbox({}, TextEncoder, CompressionStream, DecompressionStream);

let failures = 0;
function check(name, cond, extra) {
  if (cond) {
    console.log('  ✓ ' + name);
  } else {
    failures++;
    console.log('  ✗ ' + name + (extra ? '  → ' + extra : ''));
  }
}

const text = fs.readFileSync(path.join(ROOT, 'tools', 'fixture.txt'), 'utf8');

console.log('\n[1] 词形归并');
const lemmaCases = {
  learning: 'learn', studies: 'study', stopped: 'stop', universities: 'university',
  rather: 'rather', people: 'person', became: 'become', making: 'make',
  housing: 'house', passing: 'pass', calling: 'call', using: 'use', causing: 'cause',
  courses: 'course', houses: 'house', classes: 'class', focuses: 'focus', watches: 'watch', goes: 'go',
};
Object.entries(lemmaCases).forEach(([k, v]) => check(k + ' → ' + v, api.lemmatize(k) === v, api.lemmatize(k)));

console.log('\n[2] 题型判定');
const typeCases = {
  'Section I Listening Comprehension': 'listening',
  '听力理解': 'listening',
  'Section II Reading Comprehension · Part A · Text 1': 'reading',
  'Section II Reading Comprehension · Part B': 'matching',
  'Section II Reading Comprehension · Part C': 'translation',
  'Banked Cloze': 'cloze15',
  '十五选十': 'cloze15',
  'Cloze': 'cloze',
  'Writing · Part A': 'writing',
  '写作': 'writing',
};
Object.entries(typeCases).forEach(([k, v]) => check('「' + k + '」→ ' + v, api.questionTypeOf(k) === v, api.questionTypeOf(k)));

console.log('\n[3] 固定短语词典');
const cidx = api.collocIndex();
check('词典条目 ≥ 150', cidx.size >= 150, String(cidx.size));
const sample = ['rather than', 'depend on', 'in terms of', 'carry out', 'take advantage of'];
const found = sample.filter((s) => cidx.has(s));
check('样例搭配可命中（rather than / depend on / in terms of / carry out / take advantage of）',
  found.length >= 4, 'hit=' + found.join(','));
const hits = api.findCollocations(['we', 'should', 'rather', 'than', 'give', 'up']);
check('findCollocations 最长优先且不重叠',
  hits.length >= 1 && hits.every((h) => h.zh) && hits.map((h) => h.key).join(',').indexOf('rather than') >= 0,
  JSON.stringify(hits.map((h) => h.key)));
const emptyHits = api.findCollocations(['apple', 'banana', 'cat']);
check('无可命中时返回空数组（不硬凑两个词）', Array.isArray(emptyHits) && emptyHits.length === 0);

console.log('\n[4] 核心词分级');
const g = (w) => (api.frequencyOf(w) || {}).grade;
check('online → 四级核心', g('online') === 'cet4', JSON.stringify(api.frequencyOf('online')));
check('develop → 四级核心', g('develop') === 'cet4', JSON.stringify(api.frequencyOf('develop')));
check('student 不算超纲（基础词兜底）', g('student') !== 'none', JSON.stringify(api.frequencyOf('student')));
check('treat 不算超纲（基础词兜底）', g('treat') !== 'none', JSON.stringify(api.frequencyOf('treat')));
check('核心词表带词性/释义', ((api.coreOf('online') || {}).pos || '').length > 0 &&
  ((api.coreOf('online') || {}).zh || '').length > 0, JSON.stringify(api.coreOf('online')));
check('未收录词返回 null', api.coreOf('zzzqqq') === null);

console.log('\n[5] 本地分析');
const a = api.analyzeDocs([{ name: 'fixture.docx', text: text }], { minFreq: 3 });
console.log('    板块 ' + a.sections.length + ' / 词次 ' + a.totalTokens + ' / 不同实词 ' + a.words.length +
  ' / 核心词 ' + a.core.length + ' / 短语 ' + a.phrases.length);
check('板块切分 ≥ 5', a.sections.length >= 5, a.sections.map((s) => s.label).join(' | '));
check('板块名含 Text 编号', a.sections.some((s) => /Text \d/.test(s.label) || /Part [ABC]/.test(s.label)));
check('每个板块都有题型（且不是空串）', a.sections.every((s) => s.type && typeof s.type === 'string'),
  a.sections.map((s) => s.label + '=' + s.type).join(' | '));
check('核心词数量 > 15', a.core.length > 15, String(a.core.length));
check('词次统计 > 500', a.totalTokens > 500, String(a.totalTokens));

const byLemma = new Map(a.words.map((w) => [w.lemma, w]));
check('student 计数 ≥ 8', (byLemma.get('student') || {}).count >= 8, String((byLemma.get('student') || {}).count));
check('learn 合并了 learning/learned', (byLemma.get('learn') || {}).count >= 6, String((byLemma.get('learn') || {}).count));
check('核心词均为 ≥3 次', a.core.every((w) => w.count >= a.minFreq));
const listenText = [
  'Part I Writing',
  'Directions: Write an essay on the topic of online education and student learning habits today.',
  'PartⅡ Listening Comprehension (30 minutes)',
  'Section A',
  'Directions: In this section you will hear two long conversations.',
  '1.',
  'A) The man wants to borrow a book about online education.',
  'B) The woman suggests studying in the library every morning.',
  'C) They plan to visit the museum together this weekend.',
  'D) The professor cancelled the lecture on digital learning.',
  'Part III Reading Comprehension',
  'Section A',
  'Online education helps students learn at their own pace and review difficult lessons repeatedly.',
].join('\n');
const la = api.analyzeDocs([{ name: 'listen.docx', text: listenText }], { minFreq: 3 });
check('听力板块出现（选项保留）', la.sections.some((s) => s.type === 'listening' && s.words > 10),
  la.sections.map((s) => s.label + '=' + s.type + '/' + s.words).join(' | '));
const stopLeak = a.core.filter((w) => api.STUDY_STOPWORDS.has(w.lemma)).map((w) => w.lemma);
check('核心词不含虚词（the/be/of 等）', stopLeak.length === 0, stopLeak.join(', '));
check('没有 "hous"/"mak" 这类残缺词干',
  !a.words.some((w) => ['hous', 'mak', 'tak', 'caus', 'cours'].indexOf(w.lemma) >= 0),
  a.words.slice(0, 8).map((w) => w.lemma).join(','));

console.log('\n[6] 词表字段（题型 / 频度）');
check('每个核心词都带 type 与 types', a.core.every((w) => w.type && Array.isArray(w.types) && w.types.length >= 1),
  a.core.slice(0, 3).map((w) => w.lemma + ':' + w.types.join('/')).join(' | '));
check('每个核心词都带 freq 分级', a.core.every((w) => w.freq && ['cet4', 'cet6', 'basic', 'none'].indexOf(w.freq.grade) >= 0),
  a.core.slice(0, 5).map((w) => w.lemma + '=' + (w.freq || {}).grade).join(','));
check('词表不含 examples（原文例句已删除）', a.core.every((w) => w.examples === undefined));

console.log('\n[7] 短语质量');
check('短语全部来自固定搭配词典', a.phrases.every((p) => cidx.has(p.key)),
  a.phrases.filter((p) => !cidx.has(p.key)).map((p) => p.key).join(', '));
check('短语长度 2–5', a.phrases.every((p) => p.n >= 2 && p.n <= 5));
check('短语都带中文意思', a.phrases.every((p) => p.zh && p.zh.length >= 1),
  a.phrases.filter((p) => !p.zh).map((p) => p.phrase).join(', '));
check('短语不带 examples（原文例句已删除）', a.phrases.every((p) => p.examples === undefined));
console.log('    示例：' + a.phrases.map((p) => p.phrase + '×' + p.count + '「' + p.zh + '」').slice(0, 8).join(' / '));

console.log('\n[8] 导出');
const core = a.core.map((w) => Object.assign(w, {
  pos: 'n.', zh: '测试释义', tags: ['cet6'], formsText: '', lemmaModel: w.lemma,
}));
const report = {
  version: '1.2.0', build: 'test', generatedAt: new Date().toISOString(),
  generatedText: '2026-12-07 16:00', files: ['fixture.docx'], minFreq: 3,
  counts: {
    words: core.length, syllabus: core.length, general: 0, phrases: a.phrases.length,
    tokens: a.totalTokens, sections: a.sections.length, uniq: a.words.length,
  },
  sections: a.sections, words: core, syllabusWords: core, generalWords: [],
  phrases: a.phrases, allWords: a.words,
};
const md = api.reportMarkdown(report);
check('Markdown 含标题与表格', md.indexOf('# 英语试卷') === 0 && md.indexOf('| # | 单词 |') > 0);
const html = api.reportHtml(report, 'body{font-family:sans-serif}');
check('HTML 独立可打开', html.indexOf('<!doctype html>') === 0 && html.indexOf('</html>') > 0);
check('HTML 已无「原文例句」「发音提示」',
  html.indexOf('原文例句') < 0 && html.indexOf('发音提示') < 0);
check('HTML 含「题型」与「核心词频度」列',
  html.indexOf('题型') > 0 && html.indexOf('核心词频度') > 0);
const csv = api.reportCsv(report, 'words');
check('CSV 有 BOM 与表头', csv.charCodeAt(0) === 0xfeff && csv.indexOf('序号,单词') === 1);

(async () => {
  const blob = await api.reportDocx(report);
  const buf = Buffer.from(await blob.arrayBuffer());
  fs.writeFileSync(path.join(ROOT, 'tools', 'test_out.docx'), buf);
  check('docx 生成（>3KB 且是 zip）', buf.length > 3000 && buf[0] === 0x50 && buf[1] === 0x4b, buf.length + ' bytes');
  console.log('\n结果：' + (failures ? failures + ' 项失败' : '全部通过') + '\n');
  process.exitCode = failures ? 1 : 0;
})();
