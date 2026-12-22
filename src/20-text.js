/* ============================================================
 * 20-text.js —— 本地分析引擎
 * 移植自旧版 Python：文本清理、板块切分、词频与词形归并、短语抽取
 * ============================================================ */
'use strict';

const STOPWORDS = new Set(('a an the and or but if while because as until unless since though although so than that ' +
  'this these those it its he she they them we us you your yours i me my mine our ours his her hers their theirs ' +
  'who whom whose which what when where why how whether not no nor only also too very just even still yet already ' +
  'always never ever often sometimes then there here now later soon again once twice will would shall should can ' +
  'could may might must ought need dare used is am are was were be been being do does did done doing have has had ' +
  'having of to in on at by for with about against between into through during before after above below from up ' +
  'down out off over under more most less least much many some any all both each every either neither another ' +
  'other others such own same few several one two three four five first second third last next per via upon onto ' +
  'within without among across along around behind beyond despite except inside outside toward towards s t re ll ve d m ' +
  'o oh hi hello yes well however therefore thus moreover furthermore nevertheless nonetheless meanwhile besides ' +
  'instead otherwise accordingly consequently hence indeed perhaps maybe probably rather quite really almost enough ' +
  'according due toward amongst whilst').split(/\s+/));

/* 旧工具 config.py 的 ENGLISH_STOPWORDS（只用于过滤核心词/词表，
   不把 however/rather/therefore 这类程度副词算作虚词，保持与旧版一致） */
const STUDY_STOPWORDS = new Set(('a an the and or but if while because as until unless since though although so than that ' +
  'this these those it its he she they them we us you your yours i me my mine our ours his her hers their theirs ' +
  'who whom whose which what when where why how whether not no nor only also too very just even still yet already ' +
  'always never ever often sometimes then there here now later soon again once twice will would shall should can ' +
  'could may might must ought need dare used is am are was were be been being do does did done doing have has had ' +
  'having of to in on at by for with about against between into through during before after above below from up ' +
  'down out off over under more most less least much many some any all both each every either neither another ' +
  'other others such own same few several one two three four five first second third last next per via upon onto ' +
  'within without among across along around behind beyond despite except inside outside toward towards off on up ' +
  's t re ll ve d m').split(/\s+/));

/* ---------------- 题型（板块 → 题目类型） ---------------- */

/* 用户要求的一排切换按钮；顺序即显示顺序 */
const QUESTION_TYPES = {
  listening: { label: '听力', order: 1 },
  cloze15: { label: '十五选十', order: 2 },
  matching: { label: '段落匹配', order: 3 },
  reading: { label: '经典阅读', order: 4 },
  cloze: { label: '完形填空', order: 5 },
  writing: { label: '写作', order: 6 },
  translation: { label: '翻译', order: 7 },
  other: { label: '其他', order: 9 },
};

/**
 * 从板块标题判断题型。
 * 六级：Part II Listening / Part III Reading Section A=选词填空(十五选十)、Section B=段落匹配、Section C=仔细阅读
 * 考研：Section I Use of English=完形、Part A=经典阅读、Part B=段落匹配、Part C=翻译
 */
function questionTypeOf(label) {
  const L = String(label || '').toLowerCase();
  const has = (re) => re.test(L);
  if (has(/listening|听力|conversation|dictation|听写|听对话/)) return 'listening';
  if (has(/writing|写作|composition/)) return 'writing';
  if (has(/translation|翻译/)) return 'translation';
  if (has(/use of english|use of language|完形/)) return 'cloze';
  if (has(/banked cloze|选词填空|word selection|十五选十/)) return 'cloze15';
  if (has(/\bcloze\b/)) return 'cloze';
  if (has(/matching|匹配|长篇阅读|信息匹配/)) return 'matching';
  const part = L.match(/part\s+([abc])(?![a-z])/);
  const section = L.match(/section\s+([abc])(?![a-z])/);
  if (part) return part[1] === 'a' ? 'reading' : part[1] === 'b' ? 'matching' : 'translation';
  if (section) return section[1] === 'a' ? 'cloze15' : section[1] === 'b' ? 'matching' : 'reading';
  if (has(/reading|阅读|passage|text/)) return 'reading';
  return 'other';
}

/* ---------------- 固定短语库（只收真正的固定搭配，词典驱动，不做滑窗拼凑） ---------------- */
const COLLOCATION_SRC = `
account for|解释；占（比例）
adapt to|适应
add to|增加；增添
adhere to|坚持；遵守
aim at|旨在；瞄准
allow for|考虑到；容许
appeal to|吸引；呼吁
apply for|申请
apply to|适用于；向…申请
approve of|赞成
argue for|主张；支持
arise from|由…引起
arrive at|得出；到达
attend to|处理；照料
attribute to|把…归因于
base on|以…为基础
bear in mind|记住
believe in|相信
belong to|属于
benefit from|从…受益
break down|分解；失灵
break out|爆发
bring about|带来；引起
bring up|提出；抚养
build on|建立在…之上
call for|需要；要求
call off|取消
call on|呼吁；拜访
care about|关心
carry out|执行；实施
catch up|赶上
come across|偶然遇到
come up with|想出
compensate for|补偿
comply with|遵守
concentrate on|集中于
consist of|由…组成
contribute to|有助于；促成
cope with|应对
count on|依靠
cut down|削减
deal with|处理；应对
depend on|依赖；取决于
deprive of|剥夺
derive from|源自
differ from|与…不同
dispose of|处理掉
draw on|利用；借鉴
engage in|从事；参与
equip with|配备
focus on|专注于
get rid of|摆脱
give rise to|引起
give up|放弃
go through|经历；通过
guard against|防范
head for|前往
hold back|阻止；隐瞒
impose on|强加于
insist on|坚持
interfere with|干扰
invest in|投资于
keep pace with|跟上
keep up with|跟上
lay off|解雇
lead to|导致
let alone|更不用说
live up to|不辜负；达到
look after|照顾
look forward to|期待
look into|调查
make up|构成；编造
make up for|弥补
make use of|利用
object to|反对
opt for|选择
participate in|参与
pay attention to|注意
pay off|得到回报；付清
pick up|学会；接人
point out|指出
prepare for|为…做准备
prevent from|阻止
profit from|从…获利
protect from|保护免受
provide with|提供
put off|推迟
put up with|忍受
refer to|提到；参考
rely on|依靠
resort to|诉诸
respond to|回应
result from|由…造成
result in|导致
run out of|用完
search for|寻找
set out|出发；着手
set up|建立
show up|出现
specialize in|专攻
stand for|代表
stand out|突出
stick to|坚持
succeed in|成功做到
suffer from|遭受
sum up|总结
take advantage of|利用
take into account|考虑到
take on|承担；呈现
take over|接管
take part in|参加
take place|发生
take up|占据；开始从事
tend to|倾向于
turn down|拒绝；调低
turn out|结果是
turn to|转向；求助于
work out|解决；算出
worry about|担心
yield to|屈服于
according to|根据
as a result|因此
as a result of|由于
as far as|就…而言
as long as|只要
as opposed to|而不是
as soon as|一…就
as well as|以及
at any rate|无论如何
at best|充其量
at least|至少
at most|最多
at present|目前
at stake|处于危险中
at the expense of|以…为代价
at the same time|同时
by contrast|相比之下
by means of|通过
by no means|决不
due to|由于
even though|即使
except for|除了
for instance|例如
for the sake of|为了
from time to time|不时
in addition|此外
in addition to|除…之外
in advance|提前
in case|万一
in charge of|负责
in common|共同
in conclusion|总之
in contrast|相比之下
in detail|详细地
in fact|事实上
in favor of|支持
in general|总体上
in line with|与…一致
in order to|为了
in other words|换言之
in particular|尤其
in place|到位；就位
in practice|实际上
in principle|原则上
in question|被讨论的；有疑问的
in response to|回应
in return|作为回报
in short|简言之
in spite of|尽管
in terms of|就…而言
in the face of|面对
in the long run|从长远看
in the meantime|与此同时
in theory|理论上
in turn|依次；反过来
in vain|徒劳
in view of|鉴于
instead of|代替
more and more|越来越
no longer|不再
not until|直到…才
on average|平均
on behalf of|代表
on purpose|故意
on the contrary|相反
on the other hand|另一方面
on the whole|总体上
prior to|在…之前
rather than|而不是
regardless of|不管
so far|到目前为止
so that|以便；因此
such as|例如
thanks to|多亏
to some extent|在某种程度上
with regard to|关于
with respect to|关于
without doubt|毫无疑问
a case in point|恰当的例子
a great deal of|大量
a number of|许多
a variety of|各种各样的
an array of|一系列
bear the brunt|承受冲击
come to terms with|接受
draw a conclusion|得出结论
form the basis|构成基础
gain ground|取得进展
make a difference|有影响
make clear|明确说明
make sense|有意义；讲得通
make sure|确保
pave the way for|为…铺路
play a part in|在…中起作用
play a role in|在…中起作用
raise awareness|提高意识
shed light on|阐明
take measures|采取措施
take steps|采取措施
the extent to which|在…程度上
the fact that|…这一事实`;

let COLLOC_INDEX = null;

/** 短语按词形归并后的键索引（懒初始化，依赖 lemmatize） */
function collocIndex() {
  if (COLLOC_INDEX) return COLLOC_INDEX;
  const map = new Map();
  COLLOCATION_SRC.trim().split('\n').forEach((line) => {
    const cut = line.indexOf('|');
    if (cut <= 0) return;
    const en = line.slice(0, cut).trim();
    const zh = line.slice(cut + 1).trim();
    if (!en) return;
    const key = en.split(/\s+/).map(lemmatize).join(' ');
    if (!map.has(key)) map.set(key, { en: en, zh: zh, n: en.split(/\s+/).length, key: key });
  });
  COLLOC_INDEX = map;
  return map;
}

const SECTION_KEYWORDS = [  [['writing', '写作', 'essay writing'], '写作'],
  [['listening', '听力'], '听力'],
  [['cloze', '完形', 'use of english', 'use of language'], '完形填空'],
  [['translation', '翻译', '英译汉', '汉译英'], '翻译'],
  [['reading comprehension', '阅读理解', '快速阅读', '阅读'], '阅读理解'],
  [['vocabulary', '选词填空', 'word selection', 'banked cloze'], '选词填空'],
  [['matching', '匹配', '长篇阅读', '信息匹配'], '匹配配对'],
  [['grammar', '语法', '词汇与结构', 'vocabulary and structure'], '词汇与结构'],
];

/* ---------------- 文本清理 ---------------- */

const CONTRACTIONS = [
  [/\bwon't\b/gi, 'will not'], [/\bcan't\b/gi, 'can not'], [/\bshan't\b/gi, 'shall not'],
  [/\bain't\b/gi, 'is not'], [/\blet's\b/gi, 'let us'], [/\bcannot\b/gi, 'can not'],
  [/n't\b/gi, ' not'], [/'re\b/gi, ' are'], [/'ve\b/gi, ' have'], [/'ll\b/gi, ' will'],
  [/'d\b/gi, ' would'], [/'m\b/gi, ' am'], [/'s\b/gi, ''],
];

const INSTRUCTION_PATTERNS = [
  /^\s*directions?\s*[:：]/i,
  /^\s*you should write your answer/i,
  /^\s*for this part\b/i,
  /^\s*write your (essay|composition|answer)/i,
  /^\s*you (may|can) not use/i,
  /^\s*mark your answers?/i,
  /^\s*(read|listen to) the (following|passage|questions?)/i,
  /^\s*each question is followed by/i,
  /^\s*choose the best answer/i,
  /^\s*answer sheet/i,
  /^\s*questions?\s+\d+\s*(to|-|–)\s*\d+/i,
  /^\s*第[一二三四五六七八九十\d]+部分\s*(听力|阅读|写作|翻译|完形|选词)/,
];

/* Directions 行里带着写作/翻译题的真实题目，不能在清洗阶段整行删掉：
   先打标记保留，等 splitSections 知道当前板块题型后，只让写作/翻译留下它。 */
const DIRECTIONS_MARK = '\u241f';
const RE_DIRECTIONS = /^\s*directions?\s*[:：]/i;
const DIRECTIONS_BOILER = [
  /you (?:are allowed|have|will have)\s+\d+\s*minutes?\s+to\b/gi,
  /\bwrite an?\s+(?:short\s+|brief\s+)?(?:letter|essay|composition|passage|summary|report)\b/gi,
  /\b(?:of|about|in)\s+(?:about\s+)?\d+\s*(?:[-–~]\s*\d+\s*)?words?\b/gi,
  /\bbased on the (?:following\s+)?(?:topic|outline|picture|cartoon|chart|information|instructions?)\b\s*[:：]?/gi,
  /\byou should write your (?:answer|essay|composition|letter)\b[^.]*\.?/gi,
  /\bread the following (?:text|passage|material)\b[^.]*\.?/gi,
  /\btranslate the underlined (?:segments?|sentences?|parts?)\b[^.]*\.?/gi,
  /^[\s,;:.。]*for this part[,\s]*/i,
];

function stripDirectionsBoiler(s) {
  let t = s;
  DIRECTIONS_BOILER.forEach((re) => { t = t.replace(re, ' '); });
  return t.replace(/\s+/g, ' ').replace(/^[\s,;:.。-]+/, '').trim();
}

/** 去掉说明性行与纯选项行，保留正文与板块标题 */
function cleanText(text) {
  let s = text.replace(/\r\n?/g, '\n').replace(/[\u00a0\u3000]/g, ' ');
  // 全角罗马数字（PartⅡ）归一化，否则 Part 标题识别不到、整段并入上一板块
  s = s.replace(/[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]/g, (c) => ({ 'Ⅰ':'I','Ⅱ':'II','Ⅲ':'III','Ⅳ':'IV','Ⅴ':'V','Ⅵ':'VI','Ⅶ':'VII','Ⅷ':'VIII','Ⅸ':'IX','Ⅹ':'X','Ⅺ':'XI','Ⅻ':'XII' }[c]));
  CONTRACTIONS.forEach(([re, rep]) => { s = s.replace(re, rep); });
  const out = [];
  // 听力板块在试卷上通常只有选项、没有原文：选项行若按其他板块那样删掉，
  // 整个 Part II 会变成空板块被并入上一段，板块统计里就看不到听力。
  // 所以进入听力 Part 后保留选项行（去掉 A) 前缀），到下一个非听力 Part 退出。
  let inListening = false;
  for (const raw of s.split('\n')) {
    const line = raw.replace(/\s+$/g, '');
    if (!line.trim()) { out.push(''); continue; }
    if (/^\s*(?:Part|PART|part)\s*(?:[IVXLC]+|\d+)\b/.test(line) || /^\s*第[一二三四五六七八九十]+\s*(?:部分|节)/.test(line)) {
      inListening = /listening|听力/i.test(line);
    }
    if (RE_DIRECTIONS.test(line)) {
      const body = stripDirectionsBoiler(line.replace(RE_DIRECTIONS, ' '));
      if (body.length >= 12) out.push(DIRECTIONS_MARK + body);
      continue;
    }
    if (INSTRUCTION_PATTERNS.some((re) => re.test(line))) continue;
    // 纯选项行：A) xxx  B) xxx  C) xxx  D) xxx
    // 听力例外：选项是听力板块在卷面上仅有的文字，保留并去掉选项字母
    if (/^\s*[A-D]\s*[\.\)、]\s*\S/.test(line) && !/[.!?]\s+[A-Z]/.test(line)) {
      if (inListening) out.push(line.replace(/^\s*[A-D]\s*[\.\)、]\s*/, ''));
      continue;
    }
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

/* ---------------- 板块切分 ---------------- */

const RE_PART = /^\s*(?:Part|PART|part)\s*([IVXLC]+|\d+|One|Two|Three|Four|Five|Six|Seven|Eight|[A-Z])\s*[\.:：\-—]?\s*(.*)$/;
const RE_CN_PART = /^\s*第[一二三四五六七八九十]+\s*(?:部分|节)\s*[\.:：\-—]?\s*(.*)$/;
const RE_SECTION = /^\s*(?:Section|SECTION|section)\s*([IVX]+|[A-Z]|\d+)\s*[\.:：\-—]?\s*(.*)$/;
const RE_PASSAGE = /^\s*(?:Passage|PASSAGE|passage)\s*(\d+|One|Two|Three|Four|Five|Six)\s*[\.:：\-—]?\s*(.*)$/;
const RE_TEXT = /^\s*(?:Text|TEXT|text)\s*(\d+|[A-Z])\s*[\.:：\-—]?\s*$/;
const RE_CN_NUM = /^\s*[一二三四五六七八九十]+\s*[、\.．]\s*(.{2,50})$/;
const RE_CAPS = /^\s*([A-Z][A-Z0-9\s&/\-()']{4,80})$/;

const DEPTH = { part: 1, section: 2, num: 2, caps: 2, part_letter: 3, passage: 4, text: 4 };

function isChinese(s) { return /[\u4e00-\u9fa5]/.test(s); }

/**
 * 板块标题只保留标题本身：截掉紧跟其后的 Directions 说明、
 * 去掉 "(30 minutes)" 这类时长括号，并限制长度，
 * 否则 doct 抽取的同一行正文会把整个板块名撑成一两百字符。
 */
function tidyHeadingName(rest) {
  let s = String(rest || '');
  s = s.replace(/\s*directions?\s*[:：][\s\S]*$/i, '');
  // 去掉尾部被同一行吸入的下一层标题（Section A / Passage 2），
  // 它由 nestedHeadingOf() 单独登记，否则 Section B 会顶着 Section A 的名字
  s = s.replace(/\s*(?:section|passage)\s*(?:[IVX]+|[A-Z]|\d+)\s*[\.:：\-—]?\s*$/gi, '');
  s = s.replace(/\(\s*\d+\s*(?:minutes?|mins?|小时|分钟)\s*\)/gi, '');
  s = s.replace(/^\s*[\(（][^\)）]{0,40}[\)）]\s*/, '');
  s = s.replace(/[\s:：,，.。\-—]+$/g, '');
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > 46) s = s.slice(0, 46).replace(/\s+\S*$/, '') + '…';
  return s;
}

/**
 * 标题后面接的东西是否像「说明文字的开头」。
 * Word 导出的卷子常把标题和 Directions 挤在同一行：
 *   "Part III Reading Comprehension (40 minutes)Section BDirections: In this section…"
 * 这种行很长，不能因为长就当成正文丢掉，否则整个板块会并进上一块、题型判定全错。
 */
function headingTailOk(rest) {
  const s = String(rest || '').trim();
  if (!s) return true;
  if (/^(directions?|this section|in this section|you (?:are|will|should))/i.test(s)) return true;
  if (/^[\(（]/.test(s)) return true;
  if (isChinese(s)) return true;
  return /^[A-Z]/.test(s);
}

/**
 * 从标题续写里摘出「下一层的标题」。
 * Word 导出常见 `Part III Reading Comprehension (40 minutes)Section ADirections: …`，
 * PART 行里同时含 Section A，若只截断不记录，下一层 Section B 就会挂着 Section A 的
 * 名字被当成 Section A（十五选十）→ 题型判定全错。返回 null 表示没有下一层标题。
 */
function nestedHeadingOf(rest) {
  // 先切掉 Directions 说明，否则 "Section ADirections:" 里的 A 后面紧贴 D，
  // 会被下面的字母边界判断当成单词的一部分而漏掉
  const s = String(rest || '').replace(/\s*directions?\s*[:：][\s\S]*$/i, '');
  const variants = [
    { kind: 'section', re: /\b(?:section|SECTION)\s*([IVX]+|[A-Z]|\d+)(?![A-Za-z])/ },
    { kind: 'passage', re: /\b(?:passage|PASSAGE)\s*(\d+|One|Two|Three|Four|Five|Six)(?![A-Za-z])/ },
  ];
  let best = null;
  for (const v of variants) {
    const m = s.match(v.re);
    if (!m) continue;
    const depth = DEPTH[v.kind] || 2;
    if (best && best.depth <= depth) continue;
    const prefix = v.kind === 'section' ? 'Section ' : 'Passage ';
    best = { kind: v.kind, depth: depth, name: prefix + m[1] };
  }
  return best;
}

function classify(line) {
  const m1 = line.match(RE_PART);
  if (m1 && (!isChinese(line) || line.length < 80) && headingTailOk(m1[2])) {
    const id = m1[1];
    const rest = tidyHeadingName(m1[2]);
    const nested = nestedHeadingOf(m1[2]);
    // 单字母 "Part A/B/C"（考研卷）属于 Section 下的一层，不能与 "Part I/II" 同深度
    if (/^[A-Z]$/.test(id)) {
      return { kind: 'part_letter', name: ('Part ' + id + (rest ? ' ' + rest : '')).trim() };
    }
    return { kind: 'part', name: ('Part ' + id + (rest ? ' ' + rest : '')).trim(), nested: nested };
  }
  const m2 = line.match(RE_CN_PART);
  if (m2) return { kind: 'part', name: tidyHeadingName(m2[0]).slice(0, 40) };
  const m3 = line.match(RE_SECTION);
  if (m3 && headingTailOk(m3[2])) {
    const rest = tidyHeadingName(m3[2]);
    return { kind: 'section', name: ('Section ' + m3[1] + (rest ? ' ' + rest : '')).trim() };
  }
  const m4 = line.match(RE_PASSAGE);
  if (m4 && line.length < 80) {
    const rest = (m4[2] || '').trim();
    return { kind: 'passage', name: ('Passage ' + m4[1] + (rest ? ' ' + rest : '')).trim() };
  }
  if (RE_TEXT.test(line)) return { kind: 'text', name: line.trim() };
  const m6 = line.match(RE_CN_NUM);
  if (m6 && line.length < 60) return { kind: 'num', name: m6[1].trim().slice(0, 30) };
  const m7 = line.match(RE_CAPS);
  if (m7 && !/[a-z]/.test(m7[1])) {
    const name = m7[1].trim();
    if (name.split(/\s+/).length <= 8) return { kind: 'caps', name: name };
  }
  return null;
}

/** 生成板块列表：[{label, text, lines}] */
function splitSections(text, docName) {
  const sections = [];
  const stack = {}; // depth -> name
  let buffer = [];
  let current = null;

  // Directions 行只对写作/翻译板块有意义（题目就在这行里），其余题型按说明文字丢弃
  const resolveDirections = (label, body) => {
    if (body.indexOf(DIRECTIONS_MARK) < 0) return body;
    const t = questionTypeOf(label);
    return body.split('\n')
      .filter((ln) => (ln.charAt(0) === DIRECTIONS_MARK ? (t === 'writing' || t === 'translation') : true))
      .map((ln) => (ln.charAt(0) === DIRECTIONS_MARK ? ln.slice(DIRECTIONS_MARK.length) : ln))
      .join('\n').trim();
  };

  const flush = () => {
    if (!current) return;
    const body = resolveDirections(current, buffer.join('\n').trim());
    if (body.length < 20) {
      // 太短，并入上一段
      if (sections.length) sections[sections.length - 1].text += '\n' + body;
      buffer = [];
      return;
    }
    sections.push({ label: current, text: body, lines: buffer.slice() });
    buffer = [];
  };

  // 统一换行：PDF/DOCX 抽出的文本常带 \r，会让 (.*)$ 类正则匹配失败、整段板块丢失
  for (const line of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
    const cls = classify(line);
    if (cls) {
      const depth = DEPTH[cls.kind] || 2;
      Object.keys(stack).forEach((d) => { if (Number(d) >= depth) delete stack[d]; });
      stack[depth] = cls.name;
      if (cls.nested) stack[cls.nested.depth] = cls.nested.name;
      const label = Object.keys(stack).sort((a, b) => a - b).map((d) => stack[d]).join(' · ');
      if (current !== label) {
        flush();
        current = label;
      }
      continue;
    }
    buffer.push(line);
  }
  flush();

  if (!sections.length) {
    const body = text.trim();
    return [{ label: '全文', text: body, lines: body.split('\n') }];
  }
  // 首个板块前的内容并入第一段（避免丢失开头的卷头信息）
  return sections.map((s) => ({ ...s, doc: docName || '' }));
}

/* ---------------- 分词与词形归并 ---------------- */

const WORD_RE = /[A-Za-z][A-Za-z'-]*/g;
const SENT_SPLIT = /(?<=[.!?。！？])\s+|\n+/;

const IRREGULAR = {
  children: 'child', people: 'person', men: 'man', women: 'woman', feet: 'foot', teeth: 'tooth',
  mice: 'mouse', geese: 'goose', phenomena: 'phenomenon', criteria: 'criterion', analyses: 'analysis',
  theses: 'thesis', crises: 'crisis', lives: 'life', knives: 'knife', wives: 'wife', leaves: 'leaf',
  halves: 'half', selves: 'self', shelves: 'shelf', wolves: 'wolf', thieves: 'thief',
  went: 'go', gone: 'go', did: 'do', done: 'do', was: 'be', were: 'be', is: 'be', am: 'be', are: 'be',
  been: 'be', had: 'have', has: 'have', said: 'say', made: 'make', took: 'take', taken: 'take',
  gave: 'give', given: 'give', found: 'find', thought: 'think', brought: 'bring', bought: 'buy',
  began: 'begin', begun: 'begin', became: 'become', came: 'come', got: 'get', gotten: 'get',
  knew: 'know', known: 'know', saw: 'see', seen: 'see', told: 'tell', wrote: 'write', written: 'write',
  spoke: 'speak', spoken: 'speak', ran: 'run', held: 'hold', kept: 'keep', left: 'leave', lost: 'lose',
  met: 'meet', paid: 'pay', rose: 'rise', risen: 'rise', sold: 'sell', sent: 'send', showed: 'show',
  shown: 'show', sat: 'sit', slept: 'sleep', spent: 'spend', stood: 'stand', taught: 'teach',
  understood: 'understand', won: 'win', wore: 'wear', worn: 'wear', grew: 'grow', grown: 'grow',
  drew: 'draw', drawn: 'draw', fell: 'fall', fallen: 'fall', felt: 'feel', flew: 'fly', flown: 'fly',
  forgot: 'forget', forgotten: 'forget', hid: 'hide', hidden: 'hide', led: 'lead', laid: 'lay',
  arose: 'arise', arisen: 'arise', dealt: 'deal', dug: 'dig', fed: 'feed', fought: 'fight', hung: 'hang',
  heard: 'hear', lent: 'lend', meant: 'mean', rode: 'ride', ridden: 'ride', rang: 'ring', rung: 'ring',
  sought: 'seek', shook: 'shake', shaken: 'shake', shot: 'shoot', sang: 'sing', sung: 'sing',
  sank: 'sink', sunk: 'sink', stole: 'steal', stolen: 'steal', struck: 'strike', swam: 'swim',
  swum: 'swim', threw: 'throw', thrown: 'throw', woke: 'wake', woken: 'wake', built: 'build',
  burnt: 'burn', caught: 'catch', chose: 'choose', chosen: 'choose', crept: 'creep', dwelt: 'dwell',
  better: 'good', best: 'good', worse: 'bad', worst: 'bad', more: 'many', most: 'many', less: 'little',
  least: 'little', further: 'far', farther: 'far', farthest: 'far', furthest: 'far',
  data: 'data', media: 'media', species: 'species', series: 'series', means: 'means',
};

// 去掉 -ing/-ed 后需补回 e 的常见词干
const MAKE_E = new Set(('mak tak writ giv hav lov liv mov com becom hop lik includ provid decid requir creat ' +
  'increas produc reduc achiev believ receiv improv remov replac describ continu argu chang shar compar compet ' +
  'contribut examin imagin measur not observ prepar recogniz refus surpr admit hous cours us caus ' +
  'achiev assum clos cycl decid declar defin determin discuss encourag forc forgiv generat ' +
  'guarante indic invit manag notic offer organis organiz persuad practic prefer propos protect promot ' +
  'promis realiz recognis refer relat reserv resolv respons sav serv solv store studi subsidi substitut ' +
  'suggest suppor suppos surviv tend').split(/\s+/).filter(Boolean));

const PLURAL_EXCEPTIONS = { goes: 'go', does: 'do', echoes: 'echo', focuses: 'focus', buses: 'bus', gases: 'gas', theses: 'thesis', crises: 'crisis', analyses: 'analysis', diagnoses: 'diagnosis' };

function lemmatize(word) {
  let w = word.toLowerCase().replace(/^'+|'+$/g, '');
  if (!w) return '';
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (w.length <= 3) return w;
  if (w.indexOf('-') > 0) return w; // 复合词保持原形

  // 名词复数
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ves') && w.length > 4) {
    const base = w.slice(0, -3);
    return base + (/(lf|rf|kn|wi|li|thie|shel|wol|hal|sel)$/.test(base) ? 'f' : 'f');
  }
  if (PLURAL_EXCEPTIONS[w]) return PLURAL_EXCEPTIONS[w];
  if (w.endsWith('es') && /(ss|x|ch|sh|z)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !/(ss|us|is|ous)$/.test(w)) return w.slice(0, -1);

  // 动词 -ed
  if (w.endsWith('ied') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('ed') && w.length > 4) {
    let stem = w.slice(0, -2);
    if (/([bdgmnprt])\1$/.test(stem)) stem = stem.slice(0, -1);
    else if (MAKE_E.has(stem)) stem = stem + 'e';
    else if (/[scgvz]$/.test(stem) && stem.length >= 3 && !/([a-z])\1$/.test(stem)) stem = stem + 'e';
    return stem;
  }

  // 动词 -ing
  if (w.endsWith('ing') && w.length > 4) {
    let stem = w.slice(0, -3);
    if (/([bdgmnprt])\1$/.test(stem)) stem = stem.slice(0, -1);
    else if (MAKE_E.has(stem)) stem = stem + 'e';
    else if (/[scgvz]$/.test(stem) && stem.length >= 3 && !/([a-z])\1$/.test(stem)) stem = stem + 'e';
    if (stem.length >= 3) return stem;
  }
  return w;
}

function tokenize(line) {
  const out = [];
  const matches = line.match(WORD_RE) || [];
  for (let m of matches) {
    m = m.toLowerCase().replace(/^'+|'+$/g, '').replace(/-+$/, '');
    if (m.length < 2) continue;
    if (/^[a-z]$/.test(m)) continue;
    out.push(m);
  }
  return out;
}

/* ---------------- 统计 ---------------- */

/** 短语匹配用分词：保留 a/an/of 等短词，否则 "a number of" 永远匹配不上 */
const PHRASE_WORD_RE = /[A-Za-z][A-Za-z'-]*/g;

function phraseTokens(sentence) {
  const out = [];
  const ms = sentence.match(PHRASE_WORD_RE) || [];
  for (let m of ms) {
    m = m.toLowerCase().replace(/^'+|'+$/g, '').replace(/-+$/, '');
    if (!m) continue;
    out.push(m);
  }
  return out;
}

/**
 * 在一句里查找固定搭配：按词形归并后做最长优先匹配，命中即占位，
 * 避免 "in addition to" 同时又被算成 "in addition"。
 */
function findCollocations(tokens) {
  const idx = collocIndex();
  const lemmas = tokens.map(lemmatize);
  const used = new Array(tokens.length).fill(false);
  const hits = [];
  for (let n = 5; n >= 2; n--) {
    for (let i = 0; i + n <= tokens.length; i++) {
      let free = true;
      for (let k = i; k < i + n; k++) { if (used[k]) { free = false; break; } }
      if (!free) continue;
      const key = lemmas.slice(i, i + n).join(' ');
      const hit = idx.get(key);
      if (!hit || hit.n !== n) continue;
      for (let k = i; k < i + n; k++) used[k] = true;
      hits.push({ key: key, zh: hit.zh, n: n, text: tokens.slice(i, i + n).join(' ') });
    }
  }
  return hits;
}

/**
 * 全文分析
 * @param {Array<{name:string, text:string}>} docs
 * @param {{minFreq:number}} opts
 */
function analyzeDocs(docs, opts) {
  const minFreq = Math.max(1, (opts && opts.minFreq) || 3);
  const sections = [];
  docs.forEach((d) => {
    const cleaned = cleanText(d.text);
    splitSections(cleaned, d.name).forEach((s) => {
      const type = questionTypeOf(s.label);
      sections.push({ label: s.label, doc: d.name, text: s.text, type: type });
    });
  });

  // 句子级遍历：词频 + 分题型计数 + 固定搭配
  const words = new Map(); // lemma -> record
  const phraseMap = new Map();
  let totalTokens = 0;

  sections.forEach((sec, si) => {
    const sentences = sec.text.split(SENT_SPLIT).map((x) => x.trim()).filter((x) => x.length > 1);
    sec.words = 0;
    sec.uniq = new Set();

    for (const sent of sentences) {
      const tokens = tokenize(sent);
      if (!tokens.length) continue;
      totalTokens += tokens.length;
      sec.words += tokens.length;

      for (const tok of tokens) {
        sec.uniq.add(tok);
        const lem = lemmatize(tok);
        let rec = words.get(lem);
        if (!rec) {
          rec = { lemma: lem, count: 0, surfaces: new Map(), sections: new Map(), types: new Map() };
          words.set(lem, rec);
        }
        rec.count += 1;
        rec.surfaces.set(tok, (rec.surfaces.get(tok) || 0) + 1);
        rec.sections.set(si, (rec.sections.get(si) || 0) + 1);
        rec.types.set(sec.type, (rec.types.get(sec.type) || 0) + 1);
      }

      // 固定搭配：词典最长匹配（只收动词短语/介词搭配/固定表达）
      const hits = findCollocations(phraseTokens(sent));
      for (const h of hits) {
        let p = phraseMap.get(h.key);
        if (!p) {
          p = { key: h.key, phrase: h.text, n: h.n, count: 0, sections: new Map(),
            types: new Map(), zh: h.zh };
          phraseMap.set(h.key, p);
        }
        p.count += 1;
        p.sections.set(si, (p.sections.get(si) || 0) + 1);
        p.types.set(sec.type, (p.types.get(sec.type) || 0) + 1);
      }
    }
    sec.sentences = sentences.length;
  });

  const typeOfWord = (types) => {
    let best = 'other';
    let bestN = 0;
    types.forEach((c, t) => { if (c > bestN) { bestN = c; best = t; } });
    return best;
  };

  // 词形：只保留出现过的变体；虚词与纯数字不进词表
  const wordList = Array.from(words.values())
    .filter((r) => !STUDY_STOPWORDS.has(r.lemma) && r.lemma.length >= 2 && !/^\d+$/.test(r.lemma))
    .map((r) => {
    const forms = Array.from(r.surfaces.entries())
      .filter(([s]) => s !== r.lemma)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const typeList = Array.from(r.types.keys());
    // 核心词表（四级/六级）离线提供词性 + 中文释义，命中就不必再走大模型
    const coreHit = coreOf(r.lemma);
    const tags = [];
    if (coreHit && coreHit.books.indexOf('4') >= 0) tags.push('cet4');
    if (coreHit && coreHit.books.indexOf('6') >= 0) tags.push('cet6');
    return {
      lemma: r.lemma,
      count: r.count,
      freq: frequencyOf(r.lemma),
      surface: Array.from(r.surfaces.keys())[0],
      forms: forms.map(([s, c]) => ({ surface: s, count: c })),
      sections: Array.from(r.sections.keys()),
      sectionCount: r.sections.size,
      sectionDetail: Array.from(r.sections.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6)
        .map(([i, c]) => sections[i].label + '(' + c + ')'),
      type: typeOfWord(r.types),
      types: typeList,
      pos: (coreHit && coreHit.pos) || '',
      zh: (coreHit && coreHit.zh) || '',
      tags: tags,
      lemmaModel: '',
      local: !!coreHit,
    };
  });

  // 短语：词典命中即为真固定搭配，按出现次数排序；一次都没出现的自然不在表中
  const phrases = Array.from(phraseMap.values())
    .sort((a, b) => b.count - a.count || b.n - a.n || a.phrase.localeCompare(b.phrase))
    .slice(0, 300)
    .map((p) => ({
      key: p.key,
      phrase: p.phrase,
      n: p.n,
      count: p.count,
      type: typeOfWord(p.types),
      types: Array.from(p.types.keys()),
      sections: Array.from(p.sections.keys()),
      sectionCount: p.sections.size,
      sectionDetail: Array.from(p.sections.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5)
        .map(([i, c]) => sections[i].label + '(' + c + ')'),
      zh: p.zh,
    }));

  const core = wordList.filter((w) => w.count >= minFreq)
    .sort((a, b) => b.count - a.count || a.lemma.localeCompare(b.lemma));

  return {
    sections: sections.map((s) => ({
      label: s.label,
      doc: s.doc,
      type: s.type,
      chars: s.text.length,
      words: s.words || 0,
      uniq: s.uniq ? s.uniq.size : 0,
      sentences: s.sentences || 0,
      topic: '',
      points: [],
    })),
    words: wordList.sort((a, b) => b.count - a.count),
    core,
    phrases,
    totalTokens,
    totalUniq: wordList.length,
    minFreq,
  };
}
